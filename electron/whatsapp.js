function createWhatsapp() {
  const pending = async () => {
    throw new Error('WhatsApp is not implemented yet');
  };
  return { status: pending, preview: pending, send: pending };
}

module.exports = { createWhatsapp };
