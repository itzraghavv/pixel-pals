package realtime

import "math/rand/v2"

type quizQuestion struct {
	text    string
	choices [4]string
	correct int
}

// shuffled moves the right answer, listed first in the bank, to a random place.
func (q quizQuestion) shuffled() quizQuestion {
	answer := q.choices[q.correct]
	rand.Shuffle(len(q.choices), func(i, j int) { q.choices[i], q.choices[j] = q.choices[j], q.choices[i] })
	for i, choice := range q.choices {
		if choice == answer {
			q.correct = i
		}
	}
	return q
}

var quizBank = []quizQuestion{
	{"Which port does HTTPS use by default?", [4]string{"443", "80", "22", "8080"}, 0},
	{"What does CSS stand for?", [4]string{"Cascading Style Sheets", "Computer Style System", "Creative Sheet Syntax", "Coded Styling Standard"}, 0},
	{"Which data structure is first in, first out?", [4]string{"Queue", "Stack", "Tree", "Heap"}, 0},
	{"What is 7 × 8?", [4]string{"56", "54", "48", "64"}, 0},
	{"Which planet is closest to the Sun?", [4]string{"Mercury", "Venus", "Mars", "Earth"}, 0},
	{"Which HTTP status means not found?", [4]string{"404", "200", "301", "500"}, 0},
	{"How many bits are in a byte?", [4]string{"8", "4", "16", "32"}, 0},
	{"Which keyword starts a goroutine?", [4]string{"go", "async", "spawn", "defer"}, 0},
	{"What is the largest ocean?", [4]string{"Pacific", "Atlantic", "Indian", "Arctic"}, 0},
	{"Which gas do plants take in?", [4]string{"Carbon dioxide", "Oxygen", "Nitrogen", "Hydrogen"}, 0},
	{"How many sides does a hexagon have?", [4]string{"6", "5", "7", "8"}, 0},
	{"Which git command copies a repository?", [4]string{"clone", "fork", "pull", "init"}, 0},
	{"What is the chemical symbol for gold?", [4]string{"Au", "Ag", "Gd", "Go"}, 0},
	{"Which of these is not a programming language?", [4]string{"HTML", "Rust", "Kotlin", "Elixir"}, 0},
	{"How many continents are there?", [4]string{"7", "5", "6", "8"}, 0},
	{"What does SQL mainly work with?", [4]string{"Relational data", "Images", "Audio", "Network packets"}, 0},
	{"Which number is prime?", [4]string{"31", "21", "27", "33"}, 0},
	{"Binary 1010 is which decimal number?", [4]string{"10", "8", "12", "5"}, 0},
	{"Who is credited with inventing the World Wide Web?", [4]string{"Tim Berners-Lee", "Alan Turing", "Ada Lovelace", "Linus Torvalds"}, 0},
	{"What colour do you get by mixing blue and yellow paint?", [4]string{"Green", "Purple", "Orange", "Brown"}, 0},
}
