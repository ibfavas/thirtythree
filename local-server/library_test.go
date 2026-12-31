package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
)

func fixture(t *testing.T, path string, data []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
}

func testPlayer(t *testing.T, root string) http.Handler {
	t.Helper()
	library, err := newLibrary(root)
	if err != nil {
		t.Fatal(err)
	}
	return player(fstest.MapFS{"index.html": {Data: []byte("<title>ThirtyThree</title>")}}, library)
}

func request(t *testing.T, h http.Handler, method, path string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, "http://"+address+path, nil)
	for key, value := range headers {
		if key == "Host" {
			r.Host = value
		} else {
			r.Header.Set(key, value)
		}
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if _, ok := w.Header()["Access-Control-Allow-Origin"]; ok {
		t.Error("unexpected Access-Control-Allow-Origin header")
	}
	return w
}

func TestLibraryFeedAndRanges(t *testing.T) {
	root := filepath.Join(t.TempDir(), "Music")
	data := bytes.Repeat([]byte("0123456789abcdef"), 128)
	types := map[string]string{
		".mp3": "audio/mpeg", ".flac": "audio/flac", ".wav": "audio/wav", ".ogg": "audio/ogg",
		".opus": "audio/ogg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".webm": "audio/webm",
	}
	for ext := range types {
		fixture(t, filepath.Join(root, "Artist", "Track"+strings.ToUpper(ext)), data)
	}
	for _, name := range []string{"track.aif", "track.aiff", "track.txt", "cover.jpg", ".hidden.wav", ".hidden/track.wav"} {
		fixture(t, filepath.Join(root, name), data)
	}
	outside := filepath.Join(t.TempDir(), "external.mp3")
	fixture(t, outside, data)
	if err := os.Symlink(outside, filepath.Join(root, "link.mp3")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Dir(outside), filepath.Join(root, "outside")); err != nil {
		t.Fatal(err)
	}
	h := testPlayer(t, root)
	w := request(t, h, "GET", "/api/files", map[string]string{
		"Host": "LOCALHOST:3333", "Sec-Fetch-Site": "same-origin",
		"Referer": "http://localhost:3333/",
	})
	if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Content-Type") != "application/json" {
		t.Fatalf("files status=%d headers=%v", w.Code, w.Header())
	}
	var feed catalog
	if err := json.Unmarshal(w.Body.Bytes(), &feed); err != nil {
		t.Fatal(err)
	}
	if !feed.Enabled || feed.RootName != "Music" || len(feed.Tracks) != len(types) || strings.Contains(w.Body.String(), root) {
		t.Fatalf("unexpected library feed: %s", w.Body.String())
	}
	for _, entry := range feed.Tracks {
		if id := fmt.Sprintf("%x", sha256.Sum256([]byte(entry.RelPath))); id != entry.ID || !validID.MatchString(entry.ID) {
			t.Fatalf("invalid ID for %q: %q", entry.RelPath, entry.ID)
		}
		if entry.RelPath != "Artist/"+entry.Name || entry.MtimeMs <= 0 || entry.Size != int64(len(data)) {
			t.Fatalf("unexpected metadata: %+v", entry)
		}
		w := request(t, h, "GET", "/api/track/"+entry.ID, map[string]string{"Range": "bytes=0-1023"})
		if w.Code != 206 || !bytes.Equal(w.Body.Bytes(), data[:1024]) {
			t.Fatalf("%s range status=%d size=%d", entry.Ext, w.Code, w.Body.Len())
		}
		for key, want := range map[string]string{
			"Accept-Ranges": "bytes", "Content-Range": "bytes 0-1023/2048", "Content-Type": types[entry.Ext],
			"Cross-Origin-Resource-Policy": "same-origin", "X-Content-Type-Options": "nosniff",
			"Cache-Control": "private, no-cache, no-store", "Content-Disposition": "inline", "Referrer-Policy": "no-referrer",
		} {
			if got := w.Header().Get(key); got != want {
				t.Errorf("%s: %s = %q, want %q", entry.Ext, key, got, want)
			}
		}
	}
}

func TestAPIRejections(t *testing.T) {
	h := testPlayer(t, t.TempDir())
	for _, tc := range []struct {
		name, method, path string
		headers            map[string]string
		status             int
	}{
		{"literal traversal", "GET", "/api/track/../", nil, 400},
		{"encoded traversal", "GET", "/api/track/%2e%2e%2foutside.mp3", nil, 400},
		{"multiple segments", "GET", "/api/track/folder/file", nil, 400},
		{"short", "GET", "/api/track/abc", nil, 400},
		{"uppercase", "GET", "/api/track/" + strings.Repeat("A", 64), nil, 400},
		{"non-hex", "GET", "/api/track/" + strings.Repeat("z", 64), nil, 400},
		{"unknown", "GET", "/api/track/" + strings.Repeat("a", 64), nil, 404},
		{"meta malformed ID", "GET", "/api/meta/abc", nil, 400},
		{"meta multiple segments", "GET", "/api/meta/folder/file", nil, 400},
		{"meta encoded traversal", "GET", "/api/meta/%2e%2e%2foutside.flac", nil, 400},
		{"meta host", "GET", "/api/meta/" + strings.Repeat("a", 64), map[string]string{"Host": "evil.com:3333"}, 403},
		{"meta fetch cross-site", "GET", "/api/meta/" + strings.Repeat("a", 64), map[string]string{"Sec-Fetch-Site": "cross-site"}, 403},
		{"meta origin", "GET", "/api/meta/" + strings.Repeat("a", 64), map[string]string{"Origin": "https://evil.example"}, 403},
		{"host", "GET", "/api/files", map[string]string{"Host": "evil.com:3333"}, 403},
		{"host port", "GET", "/api/files", map[string]string{"Host": "localhost:8888"}, 403},
		{"fetch cross-site", "GET", "/api/files", map[string]string{"Sec-Fetch-Site": "cross-site"}, 403},
		{"fetch same-site", "GET", "/api/files", map[string]string{"Sec-Fetch-Site": "same-site"}, 403},
		{"origin", "GET", "/api/files", map[string]string{"Origin": "https://evil.example"}, 403},
		{"origin null", "GET", "/api/files", map[string]string{"Origin": "null"}, 403},
		{"referer", "GET", "/api/files", map[string]string{"Referer": "http://localhost:3333.evil.example/music"}, 403},
		{"csrf", "POST", "/api/rescan", nil, 403},
		{"preflight", "OPTIONS", "/api/rescan", map[string]string{"Origin": "https://evil.example"}, 403},
		{"api fallback", "GET", "/api/missing", map[string]string{"Accept": "text/html"}, 404},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := request(t, h, tc.method, tc.path, tc.headers)
			if w.Code != tc.status {
				t.Fatalf("status=%d, want %d", w.Code, tc.status)
			}
		})
	}
}

func TestFileAndDirectorySymlinkSwaps(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	for _, name := range []string{"track.flac", "album/track.flac"} {
		fixture(t, filepath.Join(root, name), []byte("inside"))
	}
	fixture(t, filepath.Join(outside, "track.flac"), []byte("outside"))
	h := testPlayer(t, root)
	for _, name := range []string{"track.flac", "album"} {
		path := filepath.Join(root, name)
		target := outside
		if name == "track.flac" {
			target = filepath.Join(outside, name)
		}
		if err := os.Rename(path, path+".old"); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(target, path); err != nil {
			t.Fatal(err)
		}
	}
	for _, rel := range []string{"track.flac", "album/track.flac"} {
		id := fmt.Sprintf("%x", sha256.Sum256([]byte(rel)))
		for _, route := range []string{"/api/track/", "/api/meta/"} {
			w := request(t, h, "GET", route+id, nil)
			if w.Code != 404 || strings.Contains(w.Body.String(), outside) {
				t.Fatalf("replaced %s at %s: %d %s", rel, route, w.Code, w.Body.String())
			}
		}
	}
}

func TestRescanPublishesSnapshot(t *testing.T) {
	root := t.TempDir()
	h := testPlayer(t, root)
	fixture(t, filepath.Join(root, "song.mp3"), []byte("music"))
	headers := map[string]string{"X-ThirtyThree-Request": "1", "Origin": "http://" + address}
	var readers sync.WaitGroup
	for i := 0; i < 8; i++ {
		readers.Add(1)
		go func() {
			defer readers.Done()
			for j := 0; j < 10; j++ {
				w := request(t, h, "GET", "/api/files", nil)
				var feed catalog
				if err := json.Unmarshal(w.Body.Bytes(), &feed); err != nil || !feed.Enabled || feed.Tracks == nil || len(feed.Tracks) > 1 {
					t.Errorf("unexpected concurrent response: %s", w.Body.String())
				}
			}
		}()
	}
	w := request(t, h, "POST", "/api/rescan", headers)
	readers.Wait()
	var result struct{ Count, Timestamp int64 }
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || w.Code != 200 || result.Count != 1 || result.Timestamp <= 0 {
		t.Fatalf("rescan status=%d body=%s", w.Code, w.Body.String())
	}
	if w := request(t, h, "POST", "/api/rescan", headers); w.Code != 429 {
		t.Fatalf("rescan cooldown status=%d", w.Code)
	}
	id := fmt.Sprintf("%x", sha256.Sum256([]byte("song.mp3")))
	if w := request(t, h, "GET", "/api/track/"+id, nil); w.Code != 200 || w.Body.String() != "music" {
		t.Fatalf("rescanned file status=%d body=%s", w.Code, w.Body.String())
	}
}

func TestLibraryDisabledAndInvalidRoot(t *testing.T) {
	h := testPlayer(t, "")
	w := request(t, h, "GET", "/api/files", nil)
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"enabled":false,"tracks":[]}` {
		t.Fatalf("disabled response status=%d body=%s", w.Code, w.Body.String())
	}
	if w := request(t, h, "GET", "/api/track/"+strings.Repeat("0", 64), nil); w.Code != 404 {
		t.Fatalf("disabled track status=%d", w.Code)
	}
	root := filepath.Join(t.TempDir(), "not-a-directory")
	if _, err := newLibrary(root); err == nil || strings.Contains(err.Error(), root) {
		t.Fatalf("missing root error: %v", err)
	}
	fixture(t, root, nil)
	if _, err := newLibrary(root); err == nil || strings.Contains(err.Error(), root) {
		t.Fatalf("file root error: %v", err)
	}
}
