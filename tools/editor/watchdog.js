// Imported into the playtest server the editor starts (node --import): it ends with the editor, however that ended.
// Its stdin is a pipe the editor holds, which closes even when the editor is killed outright.
const end = () => process.exit(0);
process.stdin.on('end', end).on('close', end).on('error', end);
process.stdin.resume();
