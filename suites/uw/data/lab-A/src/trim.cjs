module.exports = s => s === null ? '' : s.trim().replace(/ {2,}/g, ' ');
