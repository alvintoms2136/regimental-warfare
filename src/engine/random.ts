const uint32Values = 0x1_0000_0000;

function nextUint32(state: number): { value: number; state: number } {
  const nextState = (state + 0x6d2b79f5) >>> 0;
  let value = Math.imul(nextState ^ (nextState >>> 15), nextState | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return { value: (value ^ (value >>> 14)) >>> 0, state: nextState };
}

export function rollDie(initialState: number, sides: number): { value: number; state: number } {
  // Reject the incomplete tail so each face has the same number of uint32 inputs.
  const limit = uint32Values - (uint32Values % sides);
  let roll = nextUint32(initialState);
  while (roll.value >= limit) roll = nextUint32(roll.state);
  return { value: (roll.value % sides) + 1, state: roll.state };
}
