export function clampThreshold(value, fallback = 80) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return fallback;
  return Math.max(0, Math.min(100, numericValue));
}

export function getQuizPassThreshold(component, globalThreshold = 80) {
  return component?.passThreshold ?? globalThreshold ?? 80;
}

export function applyQuizThreshold(state, compId, value) {
  const threshold = clampThreshold(value, state?.settings?.passThreshold ?? 80);
  if (!state) return state;

  const libraryEntry = state.library?.find((item) => item.id === compId);
  if (libraryEntry) libraryEntry.passThreshold = threshold;

  state.sites?.forEach((site) => {
    const siteComponent = site.components?.find((item) => item.id === compId);
    if (siteComponent) siteComponent.passThreshold = threshold;
  });

  return state;
}
