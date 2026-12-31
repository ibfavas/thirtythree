//go:build !linux

package main

import "os"

// The caller checks containment before opening and compares the opened file's identity afterward.
func openTrack(path string) (*os.File, error) {
	return os.Open(path)
}
