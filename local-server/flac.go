package main

import (
	"io"
	"net/http"
	"strconv"
)

const maxFLACHeader = 16 << 20

func (l *musicLibrary) meta(w http.ResponseWriter, r *http.Request) {
	entry, f, info := l.openIndexed(w, r)
	if f == nil {
		return
	}
	defer f.Close()
	if entry.Ext != ".flac" {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	end, ok := flacHeaderEnd(f, info.Size())
	if !ok {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	w.Header().Set("Content-Type", "audio/flac")
	w.Header().Set("Content-Length", strconv.FormatInt(end, 10))
	w.Header().Set("X-ThirtyThree-Total-Size", strconv.FormatInt(info.Size(), 10))
	if r.Method != http.MethodHead {
		io.CopyN(w, f, end)
	}
}

// flacHeaderEnd skips block payloads using seeks and reads only their headers.
func flacHeaderEnd(f io.ReadSeeker, size int64) (int64, bool) {
	limit := min(size, maxFLACHeader)
	var marker [4]byte
	if _, err := io.ReadFull(f, marker[:]); err != nil {
		return 0, false
	}
	end := int64(len(marker))
	if string(marker[:3]) == "ID3" {
		var tag [10]byte
		copy(tag[:], marker[:])
		if _, err := io.ReadFull(f, tag[4:]); err != nil {
			return 0, false
		}
		var payload int64
		for _, b := range tag[6:] {
			if b&0x80 != 0 {
				return 0, false
			}
			payload = payload<<7 | int64(b)
		}
		offset := int64(len(tag)) + payload
		if tag[5]&0x10 != 0 {
			offset += 10
		}
		end = offset + int64(len(marker))
		if end > limit {
			return 0, false
		}
		if _, err := f.Seek(offset, io.SeekStart); err != nil {
			return 0, false
		}
		if _, err := io.ReadFull(f, marker[:]); err != nil {
			return 0, false
		}
	}
	if string(marker[:]) != "fLaC" {
		return 0, false
	}
	var header [4]byte
	for block := 0; block < 256; block++ {
		end += int64(len(header))
		if end > limit {
			return 0, false
		}
		if _, err := io.ReadFull(f, header[:]); err != nil {
			return 0, false
		}
		kind := header[0] & 0x7f
		length := int64(header[1])<<16 | int64(header[2])<<8 | int64(header[3])
		if kind == 127 || (block == 0 && (kind != 0 || length != 34)) || (block > 0 && kind == 0) {
			return 0, false
		}
		end += length
		if end > limit {
			return 0, false
		}
		if _, err := f.Seek(length, io.SeekCurrent); err != nil {
			return 0, false
		}
		if header[0]&0x80 != 0 {
			return end, true
		}
	}
	return 0, false
}
