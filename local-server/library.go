package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	maxDepth    = 16
	maxTracks   = 25000
	rescanDelay = 3 * time.Second
)

var audioTypes = map[string]string{
	".mp3": "audio/mpeg", ".flac": "audio/flac", ".wav": "audio/wav", ".ogg": "audio/ogg",
	".opus": "audio/ogg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".webm": "audio/webm",
}
var validID = regexp.MustCompile(`^[0-9a-f]{64}$`)

type trackRecord struct {
	ID      string `json:"id"`
	RelPath string `json:"relPath"`
	Name    string `json:"name"`
	Ext     string `json:"ext"`
	Size    int64  `json:"size"`
	MtimeMs int64  `json:"mtimeMs"`
	path    string
}

type catalog struct {
	Enabled   bool          `json:"enabled"`
	RootName  string        `json:"rootName,omitempty"` // Browser folder imports include this basename in preference keys.
	Tracks    []trackRecord `json:"tracks"`
	byID      map[string]int
	scannedAt time.Time
}

type musicLibrary struct {
	root        string
	index       atomic.Pointer[catalog] // A published snapshot is never mutated.
	scanMu      sync.Mutex
	lastAttempt time.Time
}

func newLibrary(dir string) (*musicLibrary, error) {
	l := &musicLibrary{}
	if dir == "" {
		l.index.Store(&catalog{Tracks: []trackRecord{}})
		return l, nil
	}
	root, err := filepath.Abs(dir)
	if err == nil {
		root, err = filepath.EvalSymlinks(root)
	}
	if err != nil {
		return nil, errors.New("cannot resolve music directory, check --music-dir or THIRTYTHREE_MUSIC_DIR")
	}
	l.root = root
	if err := l.scan(); err != nil {
		return nil, err
	}
	return l, nil
}

func (l *musicLibrary) scan() error {
	next := &catalog{Enabled: true, RootName: filepath.Base(l.root), Tracks: []trackRecord{}, byID: make(map[string]int)}
	if filepath.Dir(l.root) == l.root {
		next.RootName = ""
	}
	err := filepath.WalkDir(l.root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if path == l.root {
			if !d.IsDir() {
				return fs.ErrInvalid
			}
			return nil
		}
		if strings.HasPrefix(d.Name(), ".") || d.Type()&fs.ModeSymlink != 0 {
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		rel, err := filepath.Rel(l.root, path)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			if strings.Count(rel, "/") >= maxDepth {
				return fs.SkipDir
			}
			return nil
		}
		ext := strings.ToLower(filepath.Ext(d.Name()))
		if audioTypes[ext] == "" || !d.Type().IsRegular() {
			return nil
		}
		info, err := d.Info()
		if err != nil || !info.Mode().IsRegular() {
			return err
		}
		hash := sha256.Sum256([]byte(rel))
		id := hex.EncodeToString(hash[:])
		next.byID[id] = len(next.Tracks)
		next.Tracks = append(next.Tracks, trackRecord{
			ID: id, RelPath: rel, Name: d.Name(), Ext: ext, Size: info.Size(), MtimeMs: info.ModTime().UnixMilli(), path: path,
		})
		if len(next.Tracks) >= maxTracks {
			return fs.SkipAll
		}
		return nil
	})
	if err != nil {
		return errors.New("cannot scan music directory, check that it is a readable directory")
	}
	next.scannedAt = time.Now()
	l.index.Store(next)
	return nil
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}

func (l *musicLibrary) files(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, l.index.Load())
}

func (l *musicLibrary) rescan(w http.ResponseWriter, r *http.Request) {
	if values := r.Header.Values("X-ThirtyThree-Request"); len(values) != 1 || values[0] != "1" {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	if l.root == "" {
		http.NotFound(w, r)
		return
	}
	if !l.scanMu.TryLock() {
		http.Error(w, "Scan in progress", http.StatusTooManyRequests)
		return
	}
	defer l.scanMu.Unlock()
	if time.Since(l.lastAttempt) < rescanDelay {
		http.Error(w, "Try again shortly", http.StatusTooManyRequests)
		return
	}
	err := l.scan()
	l.lastAttempt = time.Now()
	if err != nil {
		http.Error(w, "Scan failed", http.StatusInternalServerError)
		return
	}
	index := l.index.Load()
	writeJSON(w, map[string]int64{"count": int64(len(index.Tracks)), "timestamp": index.scannedAt.UnixMilli()})
}

// A nil file means a response was already written. The caller owns an open file.
func (l *musicLibrary) openIndexed(w http.ResponseWriter, r *http.Request) (*trackRecord, *os.File, fs.FileInfo) {
	id := r.PathValue("id")
	if !validID.MatchString(id) {
		http.Error(w, "Invalid track ID", http.StatusBadRequest)
		return nil, nil, nil
	}
	index := l.index.Load()
	i, ok := index.byID[id]
	if !ok {
		http.NotFound(w, r)
		return nil, nil, nil
	}
	entry := &index.Tracks[i]
	info, err := os.Lstat(entry.path)
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return nil, nil, nil
	}
	resolved, err := filepath.EvalSymlinks(entry.path)
	if err != nil || resolved != entry.path {
		http.NotFound(w, r)
		return nil, nil, nil
	}
	rel, err := filepath.Rel(l.root, resolved)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		http.NotFound(w, r)
		return nil, nil, nil
	}
	f, err := openTrack(resolved)
	if err != nil {
		http.NotFound(w, r)
		return nil, nil, nil
	}
	opened, err := f.Stat()
	if err != nil || !opened.Mode().IsRegular() || !os.SameFile(info, opened) {
		f.Close()
		http.NotFound(w, r)
		return nil, nil, nil
	}
	return entry, f, opened
}

func (l *musicLibrary) track(w http.ResponseWriter, r *http.Request) {
	entry, f, info := l.openIndexed(w, r)
	if f == nil {
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", audioTypes[entry.Ext])
	w.Header().Set("ETag", fmt.Sprintf("\"%s-%d-%d\"", entry.ID, info.Size(), info.ModTime().UnixMilli()))
	// Keep media out of the browser's HTTP cache as well as Cache Storage.
	w.Header().Set("Cache-Control", "private, no-cache, no-store")
	http.ServeContent(w, r, entry.Name, info.ModTime(), f)
}
