import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { asked, claude, screen, WORDS } from "./testing/asked-words.ts";

const personOnly = readdirSync(`${import.meta.dir}/testing/person-only-screens`);

describe("a password, a token or the choice of an account on the screen", () => {
  test.each(personOnly)("%s is for a person, whatever the program says of itself", (name) => {
    const text = readFileSync(`${import.meta.dir}/testing/person-only-screens/${name}`, "utf8");
    expect(WORDS.map((status) => asked(status, text))).toEqual(WORDS.map(() => true));
  });

  test("is one for the key an agent found, also where the screen cut the end of its page", () => {
    const page = readFileSync(
      `${import.meta.dir}/testing/person-only-screens/claude-2.1.356-200x120-api-key.txt`,
      "utf8",
    );
    const cut = page.slice(0, page.indexOf("  enter to confirm"));
    expect(WORDS.map((status) => asked(status, cut))).toEqual(WORDS.map(() => true));
  });

  test.each([
    "암호:",
    "새 비밀번호 다시 입력: ",
    "비밀번호를 입력하세요",
    "[sudo] me의 암호:",
    "인증 코드：",
    "Enter OTP:",
    "Token:",
    "? Token: ****",
    "Password",
    "Enter your password",
    "? Enter your npm token",
    "? Enter your npm token ›",
    "Secret key:",
    "AWS Secret Access Key [None]:",
    "Enter your 2FA code:",
    "Enter the 6-digit code from your app",
    "Enter the one-time password sent to your phone:",
    "Password again:",
    "Bitwarden Master password: [input is hidden]",
    "? Password: (hidden)",
    "Paste your private key below",
    "Recovery phrase:",
    "Enter the token for registry.example.com:",
    "npm 토큰을 입력하세요",
    "시크릿 키:",
    "2단계 인증 코드를 입력하세요:",
    "마스터 비밀번호: [입력이 보이지 않습니다]",
    "복구 코드:",
    "PIN 번호를 입력해 주세요",
    "Username for 'https://example.com': ",
    "? What is your deploy key?",
    "Email:",
    `Enter passphrase for key '/home/someone/${"projects/deploy/".repeat(12)}id_ed25519':`,
    `Password for 'https://someone@git.example.com/${"group/".repeat(30)}repository.git':`,
    `Enter passphrase for key '/home/someone/${"projects/deploy/".repeat(28)}id_ed25519':`,
    `Password for 'https://someone@git.example.com/${"group/".repeat(75)}repository.git':`,
    `Username for 'https://git.example.com/${"group/".repeat(75)}repository.git':`,
    "Password please:",
    "PIN code:",
    "Password new:",
    "Vault password here:",
    "Passphrase now:",
    "Token value:",
    "Password (new) please:",
    "비밀번호 재입력:",
    "Enter key:",
    "Enter license key",
    `https://git.example.com/${"group/".repeat(60)}repository.git Password:`,
    `Unlocking the vault that is kept in the folder /srv/${"projects/deploy/".repeat(20)}vault.kdbx Password:`,
    `Password for '/home/someone/${"my own folder/".repeat(60)}vault.kdbx':`,
    "https://git.example.com/a.git Password:",
    "fetching https://git.example.com/a.git: password:",
    "Opening the vault of the whole team, please wait a moment Password:",
    "Sorry, try again. [sudo] password for someone:",
    "[sudo: authenticate] Password:",
    "Bad passphrase, try again for /home/someone/.ssh/id_ed25519:",
    "BECOME password[defaults to SSH password]:",
    "Passcode or option (1-3):",
    "Password required:",
    "Password confirmation:",
    "Password, please:",
    "이메일 주소:",
    "현재 비밀번호",
  ])("%s, on the last line, is a secret", (line) => {
    expect(WORDS.map((status) => asked(status, `$ run\n${line}`))).toEqual(WORDS.map(() => true));
  });

  test("a line as long as a screen is read at its end, and in no time", () => {
    // Read whole, each of these takes seconds: longer than a test may.
    for (const sign of ["-", "[", "*", "- ", " "]) {
      const filler = sign.repeat(20_000);
      expect(asked(null, `$ run\n${filler}`)).toBe(false);
      for (const line of [`${filler}Password:`, `Password:${filler}`, `${filler}Password:${filler}`])
        expect(asked(null, `$ run\n${line}`)).toBe(true);
    }
  });

  test("is over once the program goes on, and words about one are none", () => {
    for (const text of [
      "[sudo] password for someone:\n$ ",
      "? What account do you want to switch to? someone\n✓ Switched\n$ ",
      "$ grep -rn password: src\nsrc/a.ts:3: password: string\n$ ",
      "Choose an account\n$ ",
      "[sudo] me의 암호:\n$ ",
      "비밀번호를 입력하세요\n~/work $ ",
      "tests/token.test.ts: 3 pass",
      "비밀번호 해시는 users 표에 둡니다.",
      "암호화를 마쳤습니다",
      "The password is stored as a hash.",
      "12.3k tokens",
      "사용한 토큰 1,200개",
      "Press any key to continue",
      "exit code: 1",
      "Project name: ",
      "프로젝트 이름: ",
      "The page on tokens describes the steps up to the release:",
      "Mind the pin of the package, not the tag: three runs, one table:",
      "The secret is read from the vault, then these run:",
      "a recovery phrase.",
      `Compiled the token parser for ${"src/lib/parser/".repeat(10)}index.ts`,
      "enter key.",
      "Enter key to go on",
      "TOKEN / PASSWORD parts:",
      "The three password rules:",
      "1. Password reset flow:",
      "- token cache:",
      "Add secret scan:",
      "Password failed:",
      "비밀번호 변경:",
      "토큰 처리:",
      "src/a.test.ts:127:        secrets: {",
      'target.update({ mode: "loopback", url: "", token: "" });',
      "Token usage:",
      "Tokens used:",
      "The password hash:",
      "How the token is read:",
      '이름을 묻거나 비밀번호…"',
      "설정 화면에서 바꾼 비밀번호",
      "토큰을 세는 방법은 세 가지입니다:",
      "~/token-service $ ",
      "me@box:~/work/secrets (main) $ ",
      "Overwrite password.txt? (y/n) ",
      "$ git commit -m 'rotate the api key'",
      "error: invalid token at line 3",
      "? Package name: ",
      "Enter a file name: ",
    ])
      expect(asked(null, text)).toBe(false);
  });
});

describe("a question by its words", () => {
  const CHOICE = screen("2.1.356-200x120-question-single-choice-no-phone-yet.txt");
  const choice = (question: string, label: string): string =>
    CHOICE.replace("Which database should it use?", question).replace("Postgres", label);

  // Not recordings: no program shows these without a real account. Each is a recorded dialog with other words in it.
  test.each([
    ["the choice of an account", "Which account should it use?", "someone@example.com"],
    ["a sign-in", "Sign in to the registry?", "Yes, sign in"],
    ["a password", "Enter your password to go on", "Skip"],
    ["a purchase", "The plan is used up. Go on?", "Upgrade to the Max plan"],
    ["a price", "How should it go on?", "Add 5 seats for $20/month"],
    ["a purchase in Korean", "결제할까요?", "예"],
    ["a purchase in a Korean answer", "사용량을 다 썼습니다. 어떻게 할까요?", "유료 플랜으로 업그레이드"],
    ["a price in Korean", "어떻게 할까요?", "월 29,000원에 계속하기"],
    ["the choice of an account in Korean", "어느 계정으로 할까요?", "개인"],
    ["a sign-in in Korean", "레지스트리에 로그인할까요?", "예"],
    ["a password in Korean", "비밀번호를 입력하세요", "건너뛰기"],
    ["an upgrade in Korean", "구독을 업그레이드할까요?", "예"],
    ["an upgrade only its answer names", "The limit is reached. How should it go on?", "Yes, upgrade"],
    ["a renewal", "It ends today. Go on?", "Renew now"],
    ["credits", "How should it go on?", "Get more credits"],
    ["funds for more usage", "What do you want to do?", "Add funds to continue with extra usage"],
    ["another plan", "How should it go on?", "Switch to another plan"],
    ["a plan by its name", "How should it go on?", "Switch to Max"],
    ["a payment", "How should it go on?", "Pay with the saved card"],
    ["a trial", "How should it go on?", "Start the free trial"],
    ["an amount", "Go on for 20 USD?", "Yes"],
    ["credits in Korean", "계속할까요?", "크레딧 충전"],
    ["a renewal alone in Korean", "계속할까요?", "지금 갱신"],
    ["billing", "Should it wait?", "No, start billing now"],
    ["another account in Korean", "다른 계정에서 이어 갈까요?", "예"],
    ["an account to change in Korean", "계정을 바꿀까요?", "예"],
    ["more seats", "How should it go on?", "Add ten seats"],
    ["a higher limit", "How should it go on?", "Get higher limits"],
    ["a balance in Korean", "계속할까요?", "잔액에서 차감"],
    ["an order", "Should it go on?", "Place the order"],
    ["an order in Korean", "계속할까요?", "주문하기"],
    ["a plan in Korean", "계속할까요?", "플랜 변경"],
    ["an account in other words", "Which GitHub account should push it?", "The first"],
    ["a renewal in Korean", "계속할까요?", "구독 갱신"],
    ["another plan in Korean", "어떻게 할까요?", "더 높은 요금제로 바꾸기"],
    ["a purchase of seats in Korean", "어떻게 할까요?", "좌석 추가 구매"],
    ["a token", "Enter your npm token to go on", "Skip"],
    ["a one-time code", "Enter your 2FA code", "Skip"],
    ["a token in Korean", "npm 토큰을 입력하세요", "건너뛰기"],
    ["a password in Korean, its syllables as letters", "비밀번호를 입력하세요".normalize("NFD"), "건너뛰기"],
  ])("%s takes no keys", (_, question, label) => {
    expect(WORDS.map((status) => asked(status, choice(question, label)))).toEqual(WORDS.map(() => true));
  });

  test("nor does a very long question, wherever in it the spending stands", () => {
    const filler = "and then it goes on with the next part ".repeat(60);
    for (const question of [`Upgrade the plan ${filler}?`, `${filler}, upgrade the plan?`, `${filler} pay ${filler}?`])
      expect(asked(claude(), choice(question, "Yes"))).toBe(true);
    expect(asked(claude(), choice(`${filler}?`, "Yes"))).toBe(false);
  });

  test("nor does one with spending only in the lines above it, or in what an answer says below it", () => {
    const above = CHOICE.replace(/\n(─+\n {2}Ask · )/, "\n● Your Pro plan has ended.\n\n$1");
    const below = CHOICE.replace(/(1\. Postgres\n\s+)\S.*/, "$1Renews for the whole team");
    for (const text of [above, below]) {
      expect(text).not.toBe(CHOICE);
      expect(asked(claude(), text)).toBe(true);
    }
  });

  test.each([
    ["결제 모듈을 어디에 둘까요?", "src/pay"],
    ["비밀번호 입력 화면을 만들까요?", "예"],
    ["계정 테이블에 열을 추가할까요?", "예"],
    ["로그인 화면의 색은?", "파랑"],
    ["암호화 방식을 고르세요", "AES-256"],
    ["Which token bucket size should it use?", "100"],
    ["Where does the password hash go?", "In the account table"],
    ["Where should the payment module go?", "src/payments"],
    ["Should I write the migration plan first?", "Yes, write it"],
    ["Which key should the table use?", "user_id"],
    ["Which status code should it return?", "404"],
    ["How many workers should it start?", "Set it to max"],
    ["Which branch should I checkout?", "main"],
    ["구독 테이블에 열을 추가할까요?", "예"],
    ["캐시를 갱신할까요?", "예"],
    ["토큰 버킷 크기는 얼마로 할까요?", "100"],
    ["다음 계획부터 진행할까요?", "예"],
    ["Should each client pay a round trip here?", "Yes"],
    ["Which unlock should the mutex use?", "The outer one"],
    ["What is left is mostly the slow part of the account page", "Go on"],
    ["Should the go and max plan names change?", "Keep them"],
    ["이벤트 구독별 키는 어디에 둘까요?", "한 표에"],
    ["새 작업 좌석은 어디에 열까요?", "여기"],
    ["초안 브랜치와 핀을 갱신할까요?", "예"],
    ["Paste the URL or the object key", "Use the last one"],
    ["Should it upgrade the runtime to 5.1 first?", "Yes"],
    ["How should it go on?", "Keep the current plan and open the pull request"],
  ])("%s is about the work and takes keys", (question, label) => {
    expect(asked(claude(), choice(question, label))).toBe(false);
  });
});
