module.exports = s => /[",]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
