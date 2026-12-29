const PDF_INSTEAD = 'You can also click Save as PDF and send that file from WhatsApp on your phone or computer.';

// What stops a WhatsApp message, and where to put it right. Asked before the owner writes the message.
export async function whatsappProblem({ partyId, partyName, partyPhone }) {
  if (!partyPhone) return { text: `${partyName} has no phone number. Click Edit there and add it.`, action: `Open ${partyName}`, to: `/parties/${partyId}` };
  const { configured, status, message } = await window.UserAPI.whatsapp.status().catch((error) => ({ configured: true, message: error.message }));
  if (configured && status === 'WORKING') return null;
  return { text: `${configured ? message : 'WhatsApp is not connected to this app yet. You connect it once in Settings.'} ${PDF_INSTEAD}`, action: 'Open Settings', to: '/settings' };
}
