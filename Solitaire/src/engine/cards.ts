/** A card is an integer 0..51: suit = floor(id/13), rank = id%13 + 1. */
export type Card = number;
export const SUITS = ['spades', 'hearts', 'clubs', 'diamonds'] as const;
export type Suit = 0 | 1 | 2 | 3;
export const suitOf = (c: Card) => Math.floor(c / 13) as Suit;
export const rankOf = (c: Card) => (c % 13) + 1;
export const isRed = (c: Card) => suitOf(c) % 2 === 1;
export const makeCard = (suit: Suit, rank: number): Card => suit * 13 + rank - 1;
export const RANK_LABEL = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUIT_GLYPH = ['♠', '♥', '♣', '♦'];
export const cardName = (c: Card) => RANK_LABEL[rankOf(c)] + SUIT_GLYPH[suitOf(c)];
export const freshDeck = (): Card[] => Array.from({ length: 52 }, (_, i) => i);
