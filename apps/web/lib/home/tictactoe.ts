export type Mark = "X" | "O" | "";

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
export const EMPTY: Mark[] = Array<Mark>(9).fill("");

const wins = (board: Mark[], mark: Mark) =>
  LINES.some((line) => line.every((cell) => board[cell] === mark));
const open = (board: Mark[]) =>
  board.flatMap((mark, cell) => (mark ? [] : [cell]));
const place = (board: Mark[], cell: number, mark: Mark) =>
  board.map((was, i) => (i === cell ? mark : was));

export type Outcome = "X" | "O" | "draw" | null;
export function outcomeOf(board: Mark[]): Outcome {
  if (wins(board, "X")) return "X";
  if (wins(board, "O")) return "O";
  return open(board).length ? null : "draw";
}

/** You play X and get an answer at once. It wins or blocks when it can, but can be beaten. */
export function play(
  board: Mark[],
  cell: number,
  random: () => number = Math.random,
): Mark[] {
  if (board[cell] || outcomeOf(board)) return board;
  const mine = place(board, cell, "X");
  if (outcomeOf(mine)) return mine;
  const cells = open(mine);
  const winning = (mark: Mark) =>
    cells.find((option) => wins(place(mine, option, mark), mark));
  const answer =
    winning("O") ?? winning("X") ?? cells[Math.floor(random() * cells.length)]!;
  return place(mine, answer, "O");
}
