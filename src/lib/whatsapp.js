// What stops a WhatsApp message, and where to put it right. Asked before the owner writes the message.
export async function whatsappProblem({ partyId, partyName, partyPhone }) {
  if (!partyPhone) return { text: `${partyName} has no phone number. Click Edit there and add it.`, action: `Open ${partyName}`, to: `/parties/${partyId}` };
  const { configured, status, message } = await window.UserAPI.whatsapp.status().catch((error) => ({ configured: true, message: error.message }));
  // Without a gateway, the message opens in the owner's own WhatsApp, which needs no setup.
  if (!configured || status === 'WORKING') return null;
  return { text: `${message} You can also remove the WAHA address in Settings and send from your own WhatsApp.`, action: 'Open Settings', to: '/settings' };
}
