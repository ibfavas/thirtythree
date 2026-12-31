// Serve the production player only on IPv4 loopback.
package main

import (
	"context"
	"errors"
	"flag"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path"
	"strings"
	"syscall"
	"time"
)

const address = "127.0.0.1:3333"

// Audius distributes artwork and media across independent HTTPS hosts.
const policy = "default-src 'self'; script-src 'self'; style-src 'self'; " +
	"img-src 'self' data: blob: https:; connect-src 'self' https://api.audius.co; media-src 'self' blob: https:; " +
	"frame-src 'none'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"

func main() {
	dir := flag.String("music-dir", os.Getenv("THIRTYTHREE_MUSIC_DIR"), "optional local music directory")
	flag.Parse()
	if flag.NArg() != 0 {
		log.Fatal("expected only the optional --music-dir flag")
	}
	dist := os.DirFS("dist")
	if _, err := fs.Stat(dist, "index.html"); err != nil {
		log.Fatal("run npm run build first")
	}
	library, err := newLibrary(*dir)
	if err != nil {
		log.Fatal(err)
	}
	server := &http.Server{
		Addr: address, Handler: player(dist, library), ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout: 60 * time.Second, MaxHeaderBytes: 1 << 20,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	done := make(chan error, 1)
	go func() { done <- server.ListenAndServe() }()
	select {
	case err := <-done:
		if !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	case <-ctx.Done():
		drain, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if server.Shutdown(drain) != nil {
			server.Close()
		}
	}
}

func localHost(host string) bool {
	return host == address || strings.EqualFold(host, "localhost:3333")
}

func localRequest(r *http.Request) bool {
	if site := r.Header.Values("Sec-Fetch-Site"); site != nil && (len(site) != 1 || site[0] != "same-origin") {
		return false
	}
	if origin := r.Header.Values("Origin"); origin != nil {
		return len(origin) == 1 && (origin[0] == "http://"+address || origin[0] == "http://localhost:3333")
	}
	if refs := r.Header.Values("Referer"); refs != nil {
		if len(refs) != 1 {
			return false
		}
		u, err := url.Parse(refs[0])
		return err == nil && u.Scheme == "http" && u.User == nil && localHost(u.Host)
	}
	return true
}

func player(dist fs.FS, library *musicLibrary) http.Handler {
	files := http.FileServerFS(dist)
	api := http.NewServeMux()
	api.HandleFunc("GET /api/files", library.files)
	api.HandleFunc("GET /api/track/{id}", library.track)
	api.HandleFunc("GET /api/meta/{id}", library.meta)
	api.HandleFunc("POST /api/rescan", library.rescan)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", policy)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		isAPI := r.URL.Path == "/api" || strings.HasPrefix(r.URL.Path, "/api/")
		if isAPI {
			h.Set("Content-Disposition", "inline")
			h.Set("Cache-Control", "no-store")
		}
		if !localHost(r.Host) {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		if isAPI {
			if !localRequest(r) {
				http.Error(w, "Forbidden", http.StatusForbidden)
				return
			}
			// Reject traversal before ServeMux can redirect a cleaned path.
			if !fs.ValidPath(r.URL.Path[1:]) || strings.Contains(r.URL.Path, "\\") {
				http.Error(w, "Bad request", http.StatusBadRequest)
				return
			}
			for _, prefix := range [...]string{"/api/track/", "/api/meta/"} {
				if id, ok := strings.CutPrefix(r.URL.Path, prefix); ok && strings.Contains(id, "/") {
					http.Error(w, "Invalid track ID", http.StatusBadRequest)
					return
				}
			}
			api.ServeHTTP(w, r)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/")
		if name != "" && (!fs.ValidPath(name) || name == "." || strings.Contains(name, "\\")) {
			http.NotFound(w, r)
			return
		}
		if path.Ext(name) == "" && strings.Contains(r.Header.Get("Accept"), "text/html") &&
			(r.Method == http.MethodGet || r.Method == http.MethodHead) {
			r.URL.Path = "/"
		}
		switch {
		case r.URL.Path == "/sw.js", r.URL.Path == "/manifest.webmanifest":
			h.Set("Cache-Control", "no-cache")
		case strings.HasPrefix(r.URL.Path, "/assets/"):
			h.Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		files.ServeHTTP(w, r)
	})
}
