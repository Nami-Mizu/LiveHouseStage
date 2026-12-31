import {
  EMAIL_VERIFICATION_TTL_HOURS,
  PASSWORD_RESET_TTL_HOURS,
  type SelfUser,
} from '@lhs/protocol'
import type { EmailSender } from './email.ts'
import type { Store, UserRecord } from './store.ts'

const HOUR_MS = 60 * 60 * 1000

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export class AccountService {
  constructor(
    private readonly store: Store,
    private readonly email: EmailSender,
    readonly publicWebUrl: string,
  ) {}

  async sendVerificationEmail(user: UserRecord): Promise<void> {
    const { token } = await this.store.createEmailVerificationToken(
      user.id,
      EMAIL_VERIFICATION_TTL_HOURS * HOUR_MS,
    )
    const link = this.buildLink('/api/auth/email/verify', token)
    const expiry = `${EMAIL_VERIFICATION_TTL_HOURS} 小时`
    await this.email.send({
      to: user.email,
      subject: '验证你的 LiveHouseStage 邮箱',
      text: `你好 ${user.nickname}，\n\n请点击以下链接验证你的邮箱：\n${link}\n\n链接 ${expiry}内有效。如果不是你本人操作，请忽略这封邮件。`,
      html: `<p>你好 ${escapeHtml(user.nickname)}，</p><p>请点击以下链接验证你的邮箱：</p><p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p><p>链接 ${expiry}内有效。如果不是你本人操作，请忽略这封邮件。</p>`,
    })
  }

  async sendPasswordResetEmail(user: UserRecord): Promise<void> {
    const { token } = await this.store.createPasswordResetToken(
      user.id,
      PASSWORD_RESET_TTL_HOURS * HOUR_MS,
    )
    const link = this.buildLink('/api/auth/password/reset', token)
    const expiry = `${PASSWORD_RESET_TTL_HOURS} 小时`
    await this.email.send({
      to: user.email,
      subject: '重置你的 LiveHouseStage 密码',
      text: `你好 ${user.nickname}，\n\n请点击以下链接重置密码：\n${link}\n\n链接 ${expiry}内有效。如果不是你本人操作，请忽略这封邮件。`,
      html: `<p>你好 ${escapeHtml(user.nickname)}，</p><p>请点击以下链接重置密码：</p><p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p><p>链接 ${expiry}内有效。如果不是你本人操作，请忽略这封邮件。</p>`,
    })
  }

  async requestPasswordReset(email: string): Promise<void> {
    const user = await this.store.getUserByEmail(email)
    if (user) {
      await this.sendPasswordResetEmail(user)
    }
  }

  async verifyEmail(token: string): Promise<SelfUser> {
    return this.store.verifyEmailWithToken(token)
  }

  async resetPassword(token: string, passwordHash: string): Promise<SelfUser> {
    return this.store.resetPasswordWithToken(token, passwordHash)
  }

  private buildLink(path: string, token: string): string {
    const url = new URL(path, this.publicWebUrl)
    url.searchParams.set('token', token)
    return url.toString()
  }
}
