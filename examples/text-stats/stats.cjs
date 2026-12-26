module.exports = function execute({ text }) {
  if (typeof text !== 'string' || text.length > 200000) {
    throw new Error('Enter text of up to 100,000 Unicode code points.');
  }
  const points = Array.from(text).length;
  if (points > 100000) throw new Error('Text exceeds 100,000 Unicode code points.');
  const lines = text.split(/\r\n?|\n/).filter(line => line.trim()).length;
  return { output: JSON.stringify({ points, lines }) };
};
