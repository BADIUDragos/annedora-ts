// Letters in any alphabet, with the marks real names use: Élise, Marie-Ève, O'Neil, J. Tremblay.
// A review shows its author's name, so nothing that could be a link gets through.
const name = /^\p{L}[\p{L}\p{M} .'’-]{0,59}$/u;

export const isValidName = (value: string) => name.test(value.trim()) && !/\.\S/.test(value);
