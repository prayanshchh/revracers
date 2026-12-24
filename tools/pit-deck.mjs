export const pitWallThin = 0.4;

export const pitDeck = (pit) => ({
  depth: pit.pitWallDeck,
  start: pit.deckStart ?? pit.garageStart,
  end: pit.deckEnd ?? pit.garageEnd,
  ramp: pit.deckRamp ?? 20,
});
