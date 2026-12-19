module.exports = (rows, q) => {
  const query = q.trim().toLowerCase();
  return query ? rows.filter(name => name.toLowerCase().includes(query)) : rows;
};
