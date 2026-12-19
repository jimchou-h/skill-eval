module.exports = (rows, q) => {
  const term = q.trim().toLowerCase();
  return term ? rows.filter(name => name.toLowerCase().includes(term)) : rows;
};
