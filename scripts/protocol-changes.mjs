export function changedDefinitions(files) {
  const names = new Set();
  for (const filename of files.flatMap(file => file.previous_filename
    ? [file.previous_filename, file.filename]
    : [file.filename])) {
    if (filename.startsWith('protocol/')) names.add(filename);
  }
  return [...names].sort();
}
