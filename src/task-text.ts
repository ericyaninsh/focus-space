const taskLimit = 160;

export function limitTask(value: string) {
  if (value.length <= taskLimit) return value;

  // Keep the existing storage limit, but never split an emoji or another grapheme.
  let end = 0;
  for (const { index, segment } of new Intl.Segmenter().segment(value)) {
    if (index + segment.length > taskLimit) break;
    end = index + segment.length;
  }
  return value.slice(0, end);
}
