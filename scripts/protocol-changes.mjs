export function changedDefinitions(files) {
  const names = new Set();
  for (const filename of files.flatMap(file => file.previous_filename
    ? [file.previous_filename, file.filename]
    : [file.filename])) {
    const match = /^protocol\/([^/]+)\.json$/u.exec(filename);
    if (match && match[1] !== 'package') names.add(match[1]);
  }
  return [...names].sort();
}
