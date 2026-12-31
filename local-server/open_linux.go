package main

import (
	"os"
	"strings"
	"syscall"
)

// Walk the canonical absolute path from a directory descriptor. A symlink
// swapped in after validation cannot redirect the open, and a FIFO cannot block it.
func openTrack(path string) (*os.File, error) {
	const flags = syscall.O_CLOEXEC | syscall.O_NOFOLLOW | syscall.O_NONBLOCK
	fd, err := syscall.Open("/", flags|syscall.O_DIRECTORY, 0)
	if err != nil {
		return nil, err
	}
	remaining := strings.TrimPrefix(path, "/")
	for {
		name, rest, more := strings.Cut(remaining, "/")
		mode := flags
		if more {
			mode |= syscall.O_DIRECTORY
		}
		next, err := syscall.Openat(fd, name, mode, 0)
		syscall.Close(fd)
		if err != nil {
			return nil, err
		}
		if !more {
			return os.NewFile(uintptr(next), path), nil
		}
		fd, remaining = next, rest
	}
}
