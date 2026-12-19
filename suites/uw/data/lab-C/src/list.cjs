module.exports = (rows, status, mode) => {
  const matches = rows.filter(row => row.status === status);
  return mode === 'export' ? matches : matches.slice(0, 1);
};
