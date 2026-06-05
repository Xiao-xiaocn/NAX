<script setup>
import { computed } from 'vue'

const props = defineProps({
  mode: { type: String, default: 'terms' }, // 'terms' | 'privacy'
})

const isTerms = computed(() => props.mode === 'terms')
const isPrivacy = computed(() => props.mode === 'privacy')
</script>

<template>
  <div>
    <!-- ═══ TERMS OF SERVICE ═══ -->
    <article v-if="isTerms" class="prose prose-sm max-w-none" :style="{ color: 'var(--text-secondary)' }">
      <h1 class="text-lg font-black tracking-tight mb-2" :style="{ color: 'var(--text-primary)' }">服务协议</h1>
      <p class="text-[11px] mb-6" :style="{ color: 'var(--text-muted)' }">最后更新：2026年6月5日</p>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">1. 服务说明</h2>
        <p class="text-[11px] leading-relaxed">
          本导航站（以下简称"本站"）是一个面向开发者的资源索引工具，提供网址导航、搜索聚合、点击统计等辅助功能。本站为个人项目，非商业运营。
        </p>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">2. 用户账户</h2>
        <ul class="text-[11px] leading-relaxed space-y-1 list-disc pl-4">
          <li>用户注册时需提供真实有效的邮箱地址，用于接收验证码和账户相关通知。</li>
          <li>用户应对其账户下的所有活动负责，包括创建的导航链接和分类内容。</li>
          <li>禁止利用本站发布、传播违法或侵权内容。</li>
          <li>禁止对本站进行反向工程、恶意攻击或未经授权的访问尝试。</li>
          <li>管理员保留暂停或终止违规账户的权利。</li>
        </ul>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">3. 数据与隐私</h2>
        <p class="text-[11px] leading-relaxed">
          本站仅收集服务运行所必需的最低限度数据。详细说明请参阅
          <span
            class="font-semibold underline cursor-pointer"
            :style="{ color: 'var(--accent)' }"
            @click="$emit('switchTab', 'privacy')"
          >《隐私政策》</span>。
        </p>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">4. 免责声明</h2>
        <ul class="text-[11px] leading-relaxed space-y-1 list-disc pl-4">
          <li>本站收录的第三方链接内容归原作者所有，本站不对其准确性、合法性承担责任。</li>
          <li>本站为开源项目，按"现状"提供，不提供任何明示或暗示的担保。</li>
          <li>因不可抗力、服务器故障、网络中断等原因导致的服务中断，本站不承担责任。</li>
          <li>用户使用本站任何功能（包括外部搜索跳转）所产生的后果由用户自行承担。</li>
        </ul>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">5. 知识产权</h2>
        <p class="text-[11px] leading-relaxed">
          本站源代码依据项目许可证开源。用户创建的内容（分类、链接描述等）由用户自行负责，用户需确保拥有或有权使用所提交的内容。
        </p>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">6. 协议变更</h2>
        <p class="text-[11px] leading-relaxed">
          本站可能不时更新本协议。重大变更将通过站内公告或邮件通知。继续使用本站即表示接受修改后的协议。
        </p>
      </section>
    </article>

    <!-- ═══ PRIVACY POLICY ═══ -->
    <article v-if="isPrivacy" class="prose prose-sm max-w-none" :style="{ color: 'var(--text-secondary)' }">
      <h1 class="text-lg font-black tracking-tight mb-2" :style="{ color: 'var(--text-primary)' }">隐私政策</h1>
      <p class="text-[11px] mb-6" :style="{ color: 'var(--text-muted)' }">最后更新：2026年6月5日</p>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">1. 我们收集哪些信息</h2>
        <ul class="text-[11px] leading-relaxed space-y-1 list-disc pl-4">
          <li><strong>账户信息</strong>：注册时提供的用户名、邮箱地址和加密存储的密码哈希值。</li>
          <li><strong>导航数据</strong>：用户创建的分类、链接及其元数据。</li>
          <li><strong>点击统计</strong>：导航链接的点击次数、点击时间和来源 IP 地址（仅用于匿名统计，不关联个人身份）。</li>
          <li><strong>技术日志</strong>：服务器标准访问日志，包含请求时间、IP、User-Agent。</li>
        </ul>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">2. 信息如何使用</h2>
        <ul class="text-[11px] leading-relaxed space-y-1 list-disc pl-4">
          <li>邮箱仅用于发送验证码和密码重置通知，不会用于营销推广。</li>
          <li>点击统计数据用于排行榜展示和服务优化，不关联到具体用户。</li>
          <li>IP 地址仅用于地理位置统计（国家级别），不存储精确位置。</li>
        </ul>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">3. 数据存储与安全</h2>
        <ul class="text-[11px] leading-relaxed space-y-1 list-disc pl-4">
          <li>所有数据存储在受访问控制的 MySQL 数据库中。</li>
          <li>密码使用 PBKDF2-SHA512 哈希算法（10万次迭代 + 随机盐值）加密存储，不可逆。</li>
          <li>登录凭证使用 JWT 签名 Token，有效期为 7 天。</li>
          <li>验证码有效期为 5 分钟，使用后立即标记为已用。</li>
        </ul>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">4. Cookie 与本地存储</h2>
        <ul class="text-[11px] leading-relaxed space-y-1 list-disc pl-4">
          <li>本站使用浏览器 localStorage 存储登录凭证（Token）、主题偏好和搜索引擎偏好。</li>
          <li>不使用第三方跟踪 Cookie 或广告网络。</li>
          <li>用户可随时清除浏览器数据以删除这些信息。</li>
        </ul>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">5. 第三方服务</h2>
        <ul class="text-[11px] leading-relaxed space-y-1 list-disc pl-4">
          <li>网站图标（Favicon）通过 Google Favicon API、Favicon.im 等第三方服务获取，请求这些服务时可能暴露目标域名。</li>
          <li>SMTP 邮件发送由用户自行配置的邮件服务器处理。</li>
          <li>本站不集成任何第三方分析或广告 SDK。</li>
        </ul>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">6. 你的权利</h2>
        <ul class="text-[11px] leading-relaxed space-y-1 list-disc pl-4">
          <li>你可随时在设置面板中查看和修改账户偏好。</li>
          <li>你创建的分类和链接可随时编辑或删除。</li>
          <li>如需彻底删除账户及相关数据，请联系管理员。</li>
        </ul>
      </section>

      <section class="mb-5">
        <h2 class="text-[13px] font-bold mb-1.5" :style="{ color: 'var(--text-primary)' }">7. 政策更新</h2>
        <p class="text-[11px] leading-relaxed">
          我们可能不定期更新本隐私政策，重大变更将通过站内公告通知。继续使用本站即表示接受更新后的政策。
        </p>
      </section>
    </article>
  </div>
</template>
