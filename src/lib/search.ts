const simplify = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Vrai si chaque mot cherché se trouve dans l'un des textes, sans tenir compte des accents ni des majuscules. */
export function matches(query: string, ...texts: string[]): boolean {
  const content = simplify(texts.join(" "));
  return simplify(query).split(/\s+/).every((word) => content.includes(word));
}
