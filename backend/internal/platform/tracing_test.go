package platform

import "testing"

func TestQueryName(t *testing.T) {
	for sql, want := range map[string]string{"-- name: GetSpace :one\nSELECT 1": "GetSpace", "begin": "begin", "SELECT 1": "SELECT", "": "query"} {
		if got := QueryName(sql); got != want {
			t.Errorf("%q: got %q, want %q", sql, got, want)
		}
	}
}
