// Serve the Pages build and its header rules on loopback.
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

func main() {
	data, err := os.ReadFile("dist/_headers")
	if err != nil {
		log.Fatal("run npm run build first: ", err)
	}
	rules := make(map[string]http.Header)
	var headers http.Header
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "/") {
			headers = make(http.Header)
			rules[line] = headers
		} else if name, value, ok := strings.Cut(line, ":"); ok {
			headers.Set(name, strings.TrimSpace(value))
		}
	}
	if rules["/*"].Get("Content-Security-Policy") == "" {
		log.Fatal("missing security headers in dist/_headers")
	}
	files := http.FileServerFS(os.DirFS("dist"))
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for pattern, fields := range rules {
			if match, _ := path.Match(pattern, r.URL.Path); pattern == "/*" || match {
				for key, values := range fields {
					w.Header()[key] = values
				}
			}
		}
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
		files.ServeHTTP(w, r)
	})
	server := http.Server{Addr: address, Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(server.ListenAndServe())
}
