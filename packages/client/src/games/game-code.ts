/**
 * The lazy code chunks each Camp Game needs, by game id: what online book
 * preparation fetches (through the service worker) so a game never launched
 * can start offline. A game lists its chunk urls here when it is split out of
 * the main bundle; until then it has none and only its art is prepared.
 */
export const CAMP_GAME_CODE: Partial<Record<string, string[]>> = {};
