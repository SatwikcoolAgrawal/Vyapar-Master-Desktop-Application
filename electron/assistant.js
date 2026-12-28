function createAssistant() {
  return {
    ask: async () => {
      throw new Error('The assistant is not implemented yet');
    },
  };
}

module.exports = { createAssistant };
