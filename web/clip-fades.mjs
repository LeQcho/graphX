// Gain envelope against media PTS. Overlapping ramps cross at their intersection.
export function planClipFade(inMs, outMs, fadeInMs, fadeOutMs, positionMs) {
  const entryEnd = inMs + fadeInMs, exitStart = outMs - fadeOutMs;
  const level = pos => Math.max(0, Math.min(1,
    fadeInMs ? (pos-inMs)/fadeInMs : 1,
    fadeOutMs ? (outMs-pos)/fadeOutMs : 1));
  const points = [];
  if (entryEnd > exitStart) {
    points.push(inMs + (outMs-inMs)*fadeInMs/(fadeInMs+fadeOutMs));
  } else {
    if (fadeInMs) points.push(entryEnd);
    if (fadeOutMs && (!fadeInMs || exitStart !== entryEnd)) points.push(exitStart);
  }
  if (fadeOutMs) points.push(outMs);
  return { gain:level(positionMs), ramps:points.filter(pos=>pos>positionMs).map(pos=>({offsetMs:pos-positionMs,gain:level(pos)})) };
}
