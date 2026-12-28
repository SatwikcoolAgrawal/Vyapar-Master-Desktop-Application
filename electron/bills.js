function createBills() {
  const pending = async () => {
    throw new Error('Bills are not implemented yet');
  };
  return { render: pending, save: pending };
}

module.exports = { createBills };
