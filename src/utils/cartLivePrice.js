// A listing's advertised price may belong to a different variant.
// Without an unambiguous match, keep the cart's existing catalog resolution.
export function cartLivePrice(item, snapshot) {
  if (!snapshot?.ok) return null;
  const option = item.selectedOption;
  if (!option && !item.selectedOptionId && !item.optionText && !item.selectedOptionName &&
      !(typeof item.options === 'string' && item.options.trim())) {
    const won = Number(snapshot.won);
    return Number.isFinite(won) && won > 0 ? { won, soldOut: Boolean(snapshot.soldOut) } : null;
  }
  const no = String(option?.live_option_no ?? '').trim();
  const name = String(option?.name_kr || option?.name || option?.name_vi || '').trim();
  const matches = (Array.isArray(snapshot.options) ? snapshot.options : []).filter(o =>
    no ? String(o?.o ?? '').trim() === no : name && String(o?.n || '').trim() === name
  );
  const match = matches.length === 1 ? matches[0] : null;
  const won = Number(match?.p);
  if (snapshot.soldOut || match?.s) return { soldOut: true };
  return Number.isFinite(won) && won > 0 ? { won, soldOut: false } : null;
}
