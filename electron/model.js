function createModel() {
  const pending = async () => {
    throw new Error('The built-in model is not implemented yet');
  };
  return { status: pending, download: pending, cancel: pending, remove: pending, start: pending, stop: () => {} };
}

module.exports = { createModel };
