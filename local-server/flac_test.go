package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"image"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

func flacBlock(kind byte, payload []byte) []byte {
	n := len(payload)
	return append([]byte{kind, byte(n >> 16), byte(n >> 8), byte(n)}, payload...)
}

func streamInfo() []byte {
	info := make([]byte, 34)
	binary.BigEndian.PutUint16(info[:2], 4096)
	binary.BigEndian.PutUint16(info[2:4], 4096)
	// 96 kHz, stereo, 24-bit, one minute of audio.
	binary.BigEndian.PutUint64(info[10:18], 96000<<44|1<<41|23<<36|96000*60)
	return info
}

func flacFixture(t *testing.T) []byte {
	t.Helper()
	comment := binary.LittleEndian.AppendUint32(nil, 0) // Empty vendor
	comment = binary.LittleEndian.AppendUint32(comment, 1)
	comment = binary.LittleEndian.AppendUint32(comment, uint32(len("TITLE=Fixture")))
	comment = append(comment, "TITLE=Fixture"...)

	var art bytes.Buffer
	if err := png.Encode(&art, image.NewRGBA(image.Rect(0, 0, 1, 1))); err != nil {
		t.Fatal(err)
	}
	picture := binary.BigEndian.AppendUint32(nil, 3) // Front cover
	picture = binary.BigEndian.AppendUint32(picture, uint32(len("image/png")))
	picture = append(picture, "image/png"...)
	for _, field := range []uint32{0, 1, 1, 32, 0, uint32(art.Len())} {
		picture = binary.BigEndian.AppendUint32(picture, field)
	}
	picture = append(picture, art.Bytes()...)
	header := append([]byte("fLaC"), flacBlock(0, streamInfo())...)
	header = append(header, flacBlock(4, comment)...)
	return append(header, flacBlock(0x80|6, picture)...)
}

func TestFLACMetadataSlice(t *testing.T) {
	header := flacFixture(t)
	tag := []byte{'I', 'D', '3', 4, 0, 0x10, 0, 0, 1, 2} // Syncsafe length 130, with footer.
	frame := append([]byte{'T', 'I', 'T', '2', 0, 0, 0, 120, 0, 0, 3}, bytes.Repeat([]byte("a"), 119)...)
	id3 := append(bytes.Clone(tag), frame...)
	id3 = append(id3, append([]byte("3DI"), tag[3:]...)...)
	for _, test := range []struct {
		name   string
		prefix []byte
	}{
		{"native", nil},
		{"with ID3v2 footer", id3},
	} {
		t.Run(test.name, func(t *testing.T) {
			root := t.TempDir()
			expected := append(bytes.Clone(test.prefix), header...)
			file := append(bytes.Clone(expected), []byte("dummy audio payload")...)
			fixture(t, filepath.Join(root, "song.flac"), file)
			id := fmt.Sprintf("%x", sha256.Sum256([]byte("song.flac")))
			h := testPlayer(t, root)
			w := request(t, h, "GET", "/api/meta/"+id, nil)
			if w.Code != http.StatusOK || !bytes.Equal(expected, w.Body.Bytes()) {
				t.Fatalf("metadata status=%d len=%d, want status=200 len=%d", w.Code, w.Body.Len(), len(expected))
			}
			for key, want := range map[string]string{
				"Content-Type": "audio/flac", "Content-Length": strconv.Itoa(len(expected)),
				"X-ThirtyThree-Total-Size": strconv.Itoa(len(file)), "Cache-Control": "no-store",
				"X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin",
				"Referrer-Policy": "no-referrer",
			} {
				if got := w.Header().Get(key); got != want {
					t.Errorf("%s=%q, want %q", key, got, want)
				}
			}
			head := request(t, h, "HEAD", "/api/meta/"+id, nil)
			if head.Code != http.StatusOK || head.Body.Len() != 0 || head.Header().Get("Content-Length") != strconv.Itoa(len(expected)) {
				t.Fatalf("HEAD metadata status=%d headers=%v size=%d", head.Code, head.Header(), head.Body.Len())
			}
		})
	}
}

func TestMetadataUnavailable(t *testing.T) {
	stream := append([]byte("fLaC"), flacBlock(0, streamInfo())...)
	for _, tc := range []struct {
		name, ext string
		data      []byte
		size      int64
	}{
		{"not FLAC", ".mp3", flacFixture(t), 0},
		{"bad marker", ".flac", []byte("FLAC"), 0},
		{"bad syncsafe byte", ".flac", []byte{'I', 'D', '3', 4, 0, 0, 0x80, 0, 0, 0}, 0},
		{"missing STREAMINFO", ".flac", []byte{'f', 'L', 'a', 'C', 0x81, 0, 0, 0}, 0},
		{"forbidden type", ".flac", append(bytes.Clone(stream), 0xff, 0, 0, 0), 0},
		{"truncated block", ".flac", append(bytes.Clone(stream), 0x81, 0, 0, 1), 0},
		{"too many blocks", ".flac", append(bytes.Clone(stream), bytes.Repeat([]byte{1, 0, 0, 0}, 256)...), 0},
		{"over 16 MiB", ".flac", append(bytes.Clone(stream), 0x81, 0xff, 0xff, 0xff), maxFLACHeader + 64},
	} {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			name := "song" + tc.ext
			path := filepath.Join(root, name)
			fixture(t, path, tc.data)
			if tc.size > 0 {
				if err := os.Truncate(path, tc.size); err != nil {
					t.Fatal(err)
				}
			}
			id := fmt.Sprintf("%x", sha256.Sum256([]byte(name)))
			w := request(t, testPlayer(t, root), "GET", "/api/meta/"+id, nil)
			if w.Code != http.StatusNoContent || w.Body.Len() != 0 || w.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("metadata status=%d headers=%v len=%d", w.Code, w.Header(), w.Body.Len())
			}
		})
	}
}

func TestFLACIfRange(t *testing.T) {
	root := t.TempDir()
	file := append(flacFixture(t), bytes.Repeat([]byte("audio"), 40)...)
	path := filepath.Join(root, "song.flac")
	fixture(t, path, file)
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	id := fmt.Sprintf("%x", sha256.Sum256([]byte("song.flac")))
	etag := fmt.Sprintf("\"%s-%d-%d\"", id, len(file), info.ModTime().UnixMilli())
	h := testPlayer(t, root)
	w := request(t, h, "GET", "/api/track/"+id, map[string]string{"Range": "bytes=32-63", "If-Range": etag})
	if w.Code != http.StatusPartialContent || w.Header().Get("Content-Type") != "audio/flac" ||
		w.Header().Get("ETag") != etag || w.Header().Get("Content-Range") != fmt.Sprintf("bytes 32-63/%d", len(file)) ||
		!bytes.Equal(w.Body.Bytes(), file[32:64]) {
		t.Fatalf("range status=%d headers=%v size=%d", w.Code, w.Header(), w.Body.Len())
	}
	w = request(t, h, "GET", "/api/track/"+id, map[string]string{"Range": "bytes=32-63", "If-Range": `"stale"`})
	if w.Code != http.StatusOK || !bytes.Equal(w.Body.Bytes(), file) {
		t.Fatalf("stale validator status=%d size=%d", w.Code, w.Body.Len())
	}
}
