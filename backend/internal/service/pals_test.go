package service

import "testing"

func TestPalNameIsVisible(t *testing.T) {
	for _, name := range []string{"Kit", "日本", "नमस्ते", "é", "🐕\u200d🦺", "❤\ufe0f", "Mr. 7"} {
		if !visible(name) {
			t.Errorf("refused %q", name)
		}
	}
	for _, name := range []string{"", " ", "\u3164", "\u2800", "a\u202eb", "\u200d", "a\u200d", "\u0301", "a\x00"} {
		if visible(name) {
			t.Errorf("accepted %q", name)
		}
	}
}
