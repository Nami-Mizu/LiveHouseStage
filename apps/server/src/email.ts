import nodemailer, { type Transporter } from 'nodemailer'

export interface EmailMessage {
  to: string
  subject: string
  text: string
  html: string
}

export interface EmailSender {
  send(message: EmailMessage): Promise<void>
}

export class ConsoleEmailSender implements EmailSender {
  constructor(private readonly log: (message: string) => void) {}

  async send(message: EmailMessage): Promise<void> {
    this.log(`[email] to=${message.to} subject=${message.subject}\n${message.text}`)
  }
}

export class SmtpEmailSender implements EmailSender {
  private readonly transport: Transporter

  constructor(
    url: string,
    private readonly from: string,
  ) {
    this.transport = nodemailer.createTransport(url)
  }

  async send(message: EmailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    })
  }
}
