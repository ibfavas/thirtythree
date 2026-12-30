// Serve the production player only on IPv4 loopback.
package main

import (
	"io/fs"
	"log"
	"net/http"
	"os"
	"path"
	"strings"
	"time"
)

const address = "127.0.0.1:3333"
const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data: blob: https://*; connect-src 'self' https://*; media-src 'self' blob: https://*; " +
	"frame-src 'none'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"

func main() {
	dist := os.DirFS("dist")
	if _, err := fs.Stat(dist, "index.html"); err != nil {
		log.Fatal("run npm run build first: ", err)
	}
	files := http.FileServerFS(dist)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", policy)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		if r.Host != address {
			http.Error(w, "Use http://"+address, http.StatusForbidden)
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
	server := http.Server{Addr: address, Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(server.ListenAndServe())
}
