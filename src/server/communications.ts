export {
  CommunicationError,
  getActiveEmailProvider,
  getGmailConfig,
  getSendGridConfig,
  getTwilioSmsConfig,
  sendEmailOtpMessage,
  sendLiveClientEmail,
  sendLiveSendGridEmail,
  sendSmsOtpMessage,
  type EmailProviderKind,
} from '../../server/services/mailer.ts';
