module.exports = value => /[",]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
