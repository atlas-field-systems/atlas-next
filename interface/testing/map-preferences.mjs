// Start general browser workflows in a flat view to keep software rendering
// cheap. The preferences and observation specs exercise terrain separately.
export function setInitialMapPreferences(page, preferences = { terrain: false }) {
  return page.addInitScript(initial => {
    const key = 'atlas.mapPreferences';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(initial));
  }, preferences);
}
