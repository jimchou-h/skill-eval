module.exports = s => /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
