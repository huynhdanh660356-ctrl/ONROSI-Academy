import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import 'https://esm.sh/mathlive@0.104.0';
import './style.css';

/* =========================================================
   1. SUPABASE
========================================================= */

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error('Thiếu VITE_SUPABASE_URL hoặc VITE_SUPABASE_ANON_KEY.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = (selector, root = document) => root.querySelector(selector);

const state = {
  user: null,
  profile: null,
  role: 'student',

  page: 'home',
  viewGrade: 'all',

  rounds: [],
  bankQuestions: [],
  attempts: [],

  currentRound: null,
  currentAttempt: null,
  questions: [],
  answers: {},

  questionIndex: 0,
  remainingSeconds: 0,
  timer: null,

  isSubmitting: false,
  isLoading: false,

  monitorEvents: [],
  monitorAttempts: [],
};

let authInitialized = false;

/* =========================================================
   2. TIỆN ÍCH
========================================================= */

function escapeHTML(value = '') {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;',
      }[char])
  );
}

function normalizeAnswer(value = '') {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/×/g, '*')
    .replace(/·/g, '*')
    .replace(/÷/g, '/')
    .replace(/:/g, '/')
    .replace(/cm2/g, 'cm²')
    .replace(/m2/g, 'm²')
    .replace(/²/g, '^2')
    .replace(/,/g, '.');
}

function formatDate(value) {
  if (!value) return 'Chưa xác định';

  return new Date(value).toLocaleString('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function formatDuration(seconds = 0) {
  const safe = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(safe / 60);
  const remain = safe % 60;

  return `${String(minutes).padStart(2, '0')}:${String(remain).padStart(
    2,
    '0'
  )}`;
}

function toast(message, type = 'info') {
  let container = $('#toast-container');

  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }

  const item = document.createElement('div');
  item.className = `toast toast-${type}`;
  item.textContent = message;

  container.appendChild(item);
  setTimeout(() => item.remove(), 4000);
}

function isAdmin() {
  return state.role === 'admin';
}

function isInvigilator() {
  return state.role === 'invigilator';
}

function isSpecialRound(round) {
  return [20, 40].includes(Number(round?.round_number));
}

function getRoundLabel(round) {
  const number = Number(round?.round_number);

  if (number === 20) return 'THI THỬ';
  if (number === 40) return 'VÒNG CHUNG KẾT';

  return `VÒNG ${number || ''}`;
}

function getRoundCategory(round) {
  const number = Number(round?.round_number);

  if (number === 20) return 'Thi thử';
  if (number === 40) return 'Chung kết';

  return 'Luyện tập';
}

function getRoundStatus(round) {
  const now = Date.now();
  const opens = round.opens_at ? new Date(round.opens_at).getTime() : null;

  const starts = round.starts_at ? new Date(round.starts_at).getTime() : null;

  if (!round.is_published) return 'Chưa xuất bản';
  if (opens && now < opens) return 'Chưa mở';
  if (starts && now < starts) return 'Chờ bắt đầu';

  return 'Đã đến giờ';
}

function getAnswerKey(round) {
  return `onrosi_answers_${round.id}_${state.user?.id || 'guest'}`;
}

function saveLocalAnswers() {
  if (!state.currentRound || !state.user) return;

  try {
    localStorage.setItem(
      getAnswerKey(state.currentRound),
      JSON.stringify(state.answers)
    );
  } catch (error) {
    console.warn('Không lưu được câu trả lời:', error);
  }
}

function restoreLocalAnswers() {
  if (!state.currentRound || !state.user) return;

  try {
    state.answers = JSON.parse(
      localStorage.getItem(getAnswerKey(state.currentRound)) || '{}'
    );
  } catch {
    state.answers = {};
  }
}

function clearLocalAnswers() {
  if (!state.currentRound || !state.user) return;

  try {
    localStorage.removeItem(getAnswerKey(state.currentRound));
  } catch (error) {
    console.warn(error);
  }
}

function answeredCount() {
  return Object.values(state.answers).filter(
    (value) => String(value ?? '').trim() !== ''
  ).length;
}

function getSelectedGrade() {
  if (isAdmin()) {
    return state.viewGrade === 'all' ? null : Number(state.viewGrade);
  }

  return state.profile?.grade ? Number(state.profile.grade) : null;
}

/* =========================================================
   3. GIAO DIỆN NỀN SÁNG - VÀNG
========================================================= */

function injectStyles() {
  if ($('#onrosi-runtime-style')) return;

  const style = document.createElement('style');
  style.id = 'onrosi-runtime-style';

  style.textContent = `
    :root {
      color-scheme: light;
      --gold: #bd9137;
      --gold-dark: #9b711f;
      --gold-pale: #fff5dc;
      --page: #fffefa;
      --panel: #ffffff;
      --text: #202020;
      --muted: #77736a;
      --border: #eadfc7;
      --danger: #c94d4d;
      --success: #27845d;
      --shadow: 0 8px 28px rgba(65,48,15,.07);
    }

    * { box-sizing: border-box; }

    html, body {
      margin: 0;
      min-height: 100%;
      background: var(--page);
      color: var(--text);
      font-family: Arial, Helvetica, sans-serif;
    }

    button, input, select, textarea { font: inherit; }
    button { cursor: pointer; }

    .onrosi-shell {
      min-height: 100vh;
      background: var(--page);
    }

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 17px 5%;
      background: #fff;
      border-bottom: 1px solid var(--border);
      box-shadow: 0 2px 12px rgba(0,0,0,.035);
      flex-wrap: wrap;
    }

    .brand {
      color: var(--gold-dark);
      font-weight: 900;
      letter-spacing: 3px;
      font-size: 28px;
    }

    .brand small {
      display: block;
      font-size: 10px;
      letter-spacing: 5px;
      color: #282828;
      margin-top: 3px;
    }

    .nav {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }

    .nav button, .btn {
      border: 1px solid var(--border);
      background: #fff;
      color: var(--text);
      border-radius: 9px;
      padding: 10px 15px;
      transition: .2s ease;
    }

    .nav button:hover, .btn:hover {
      border-color: var(--gold);
      background: var(--gold-pale);
    }

    .nav button.active, .btn-primary {
      background: var(--gold);
      border-color: var(--gold);
      color: #fff;
      font-weight: 800;
    }

    .nav button.active:hover, .btn-primary:hover {
      background: var(--gold-dark);
      color: #fff;
    }

    .btn-danger {
      color: var(--danger);
      border-color: var(--danger);
    }

    .btn:disabled {
      opacity: .45;
      cursor: not-allowed;
    }

    .container {
      width: min(1180px, 92%);
      margin: 32px auto;
    }

    .hero {
      text-align: center;
      padding: 75px 24px;
      border: 1px solid var(--border);
      border-radius: 22px;
      background:
        radial-gradient(ellipse at top, rgba(215,173,85,.17), transparent 68%),
        linear-gradient(135deg, #fff, #fffaf0);
      box-shadow: var(--shadow);
    }

    .hero-symbols {
      color: var(--gold);
      font-size: 38px;
      letter-spacing: 18px;
      margin-bottom: 24px;
    }

    .hero h1 {
      font-size: clamp(36px, 6vw, 66px);
      color: #242424;
      font-weight: 900;
      letter-spacing: 2px;
      margin: 0 0 18px;
    }

    .hero-tagline {
      color: #252525;
      font-size: clamp(25px, 4.5vw, 43px);
      line-height: 1.3;
      font-weight: 900;
      max-width: 1000px;
      margin: 22px auto;
    }

    .hero-subtitle {
      color: var(--gold-dark);
      font-size: 18px;
      font-weight: 700;
      margin-top: 18px;
    }

    .gold-line {
      width: 100px;
      height: 3px;
      background: var(--gold);
      border-radius: 10px;
      margin: 25px auto;
    }

    .card {
      background: #fff;
      border: 1px solid var(--border);
      border-radius: 15px;
      padding: 22px;
      margin-bottom: 17px;
      box-shadow: var(--shadow);
    }

    .card h2, .card h3 { color: #292929; margin-top: 0; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 16px;
    }

    .muted { color: var(--muted); }
    .gold { color: var(--gold-dark); }

    .field {
      display: grid;
      gap: 7px;
      margin-bottom: 15px;
    }

    .field label {
      color: #51452e;
      font-size: 13px;
      font-weight: 700;
    }

    .field input, .field select, .field textarea {
      width: 100%;
      padding: 12px 13px;
      background: #fff;
      border: 1px solid #ded7c9;
      color: #202020;
      border-radius: 9px;
      outline: none;
    }

    .field input:focus, .field select:focus, .field textarea:focus {
      border-color: var(--gold);
      box-shadow: 0 0 0 3px rgba(189,145,55,.12);
    }

    .field textarea {
      min-height: 100px;
      resize: vertical;
    }

    .row {
      display: flex;
      gap: 12px;
      align-items: center;
      flex-wrap: wrap;
    }

    .spread { justify-content: space-between; }

    .badge {
      display: inline-block;
      border: 1px solid #e5d3a8;
      background: var(--gold-pale);
      color: #8d681f;
      border-radius: 20px;
      padding: 6px 11px;
      font-size: 12px;
      font-weight: 700;
    }

    .table-wrap { overflow-x: auto; }

    table {
      width: 100%;
      border-collapse: collapse;
      min-width: 650px;
      background: #fff;
    }

    th, td {
      text-align: left;
      padding: 13px;
      border-bottom: 1px solid #eee8dc;
      color: #292929;
    }

    th {
      color: #8d681f;
      background: #fffaf0;
      font-weight: 800;
    }

    .question-card {
      background: #fff;
      border: 1px solid var(--border);
      border-radius: 15px;
      padding: 23px;
      margin: 18px 0;
    }

    .question-text {
      font-size: 20px;
      line-height: 1.7;
      color: #202020;
      white-space: pre-wrap;
    }

    .option {
      display: block;
      padding: 14px;
      border: 1px solid #e4ddcf;
      background: #fff;
      color: #252525;
      border-radius: 10px;
      margin: 10px 0;
      cursor: pointer;
    }

    .option:hover {
      background: #fffaf0;
      border-color: var(--gold);
    }

    .option.selected {
      border-color: var(--gold);
      background: #fff5dc;
    }

    .option input {
      margin-right: 10px;
      accent-color: var(--gold);
    }

    .exam-top {
      position: sticky;
      top: 0;
      z-index: 10;
      background: rgba(255,255,255,.96);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
      padding: 14px 5%;
      box-shadow: 0 3px 12px rgba(0,0,0,.04);
    }

    .timer {
      font-size: 26px;
      font-weight: 900;
      color: var(--gold-dark);
      font-variant-numeric: tabular-nums;
    }

    .question-nav {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin: 15px 0;
    }

    .question-nav button {
      width: 38px;
      height: 38px;
      border-radius: 8px;
      background: #fff;
      border: 1px solid var(--border);
      color: #292929;
    }

    .question-nav button.done {
      background: #e5f5ed;
      border-color: var(--success);
      color: #226e4e;
    }

    .question-nav button.current {
      background: var(--gold);
      border-color: var(--gold);
      color: #fff;
      font-weight: 800;
    }

    .monitor-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
    }

    .monitor-slot {
      min-height: 155px;
      background: #fff;
      border: 1px solid var(--border);
      border-radius: 13px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 12px;
      box-shadow: var(--shadow);
    }

    .monitor-slot .symbol {
      color: var(--gold);
      font-size: 36px;
    }

    .monitor-slot strong {
      color: var(--gold-dark);
      margin: 8px 0;
    }

    .monitor-slot small {
      color: var(--muted);
      font-weight: 700;
    }

    .toast {
      padding: 13px 17px;
      margin: 8px;
      background: #fff;
      color: #252525;
      border: 1px solid var(--border);
      border-radius: 9px;
      box-shadow: var(--shadow);
    }

    .toast-error { border-color: var(--danger); }
    .toast-success { border-color: var(--success); }

    #toast-container {
      position: fixed;
      right: 15px;
      bottom: 15px;
      z-index: 1000;
      max-width: 360px;
    }

    .auth-box {
      width: min(440px, 100%);
      margin: 35px auto;
    }

    .profile-line {
      padding: 11px 0;
      border-bottom: 1px solid #eee8dc;
    }

    .empty {
      text-align: center;
      color: var(--muted);
      padding: 30px;
    }

    math-field {
      display: block;
      width: 100%;
      background: #fff;
      color: #202020;
      border: 1px solid var(--border);
      border-radius: 9px;
      padding: 12px;
      font-size: 20px;
    }

    .category-heading {
      margin: 28px 0 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
      color: var(--gold-dark);
    }

    @media (max-width: 850px) {
      .monitor-grid { grid-template-columns: repeat(2, 1fr); }
    }

    @media (max-width: 520px) {
      .monitor-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .topbar { padding: 12px 4%; }
      .nav { width: 100%; }
      .nav button { flex: 1; }
      .container { width: 94%; }
      .hero { padding: 48px 15px; }
      .hero-tagline { font-size: 27px; }
    }
  `;

  document.head.appendChild(style);
}

/* =========================================================
   4. KHUNG ỨNG DỤNG
========================================================= */

function navButton(page, label) {
  return `
    <button data-page="${page}"
      class="${state.page === page ? 'active' : ''}">
      ${label}
    </button>
  `;
}

function renderShell(content) {
  const root = $('#app');

  if (!root) {
    throw new Error('Không tìm thấy phần tử #app trong index.html.');
  }

  root.innerHTML = `
    <div class="onrosi-shell">
      <header class="topbar">
        <div class="brand">
          ONROSI
          <small>ACADEMY</small>
        </div>

        <nav class="nav">
          ${navButton('home', 'Trang chủ')}
          ${navButton('schedule', 'Lịch thi')}
          ${state.user ? navButton('profile', 'Tài khoản') : ''}
          ${isAdmin() ? navButton('bank', 'Ngân hàng câu hỏi') : ''}
          ${
            isAdmin() || isInvigilator() ? navButton('monitor', 'Giám thị') : ''
          }
          ${
            state.user
              ? '<button data-action="logout">Đăng xuất</button>'
              : navButton('login', 'Đăng nhập')
          }
        </nav>
      </header>

      <main class="container">${content}</main>
      <div id="toast-container"></div>
    </div>
  `;
}

/* =========================================================
   5. HỒ SƠ VÀ PHÂN QUYỀN
========================================================= */

async function loadProfile() {
  if (!state.user) return;

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', state.user.id)
    .maybeSingle();

  if (error) {
    console.error('Load profile:', error);
  }

  const metadata = state.user.user_metadata || {};

  if (profile) {
    state.profile = {
      ...profile,
      full_name: profile.full_name || metadata.full_name || metadata.name || '',
      grade: profile.grade || (metadata.grade ? Number(metadata.grade) : null),
    };

    // Nếu hồ sơ cũ chưa có khối nhưng metadata có khối,
    // đồng bộ lại vào hồ sơ.
    if (!profile.grade && metadata.grade) {
      const { data } = await supabase
        .from('profiles')
        .upsert(
          {
            id: state.user.id,
            grade: Number(metadata.grade),
            full_name: state.profile.full_name,
          },
          { onConflict: 'id' }
        )
        .select()
        .maybeSingle();

      if (data) state.profile = data;
    }
  } else {
    const newProfile = {
      id: state.user.id,
      full_name: metadata.full_name || metadata.name || '',
      grade: metadata.grade ? Number(metadata.grade) : null,
      username: metadata.user_name || null,
    };

    const { data, error: insertError } = await supabase
      .from('profiles')
      .upsert(newProfile, { onConflict: 'id' })
      .select()
      .maybeSingle();

    if (!insertError) {
      state.profile = data;
    } else {
      console.error('Create profile:', insertError);
      state.profile = newProfile;
    }
  }

  const { data: roles, error: roleError } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', state.user.id);

  if (roleError) console.error('Load roles:', roleError);

  const roleList = (roles || []).map((item) => item.role);

  if (roleList.includes('admin')) {
    state.role = 'admin';
  } else if (roleList.includes('invigilator')) {
    state.role = 'invigilator';
  } else {
    state.role = 'student';
  }
}

async function saveProfile(event) {
  event.preventDefault();

  if (!state.user) return;

  const form = event.currentTarget;

  const values = {
    id: state.user.id,
    full_name: form.elements.full_name.value.trim(),
    grade: form.elements.grade.value ? Number(form.elements.grade.value) : null,
    phone: form.elements.phone.value.trim(),
    location: form.elements.location.value.trim(),
    username: form.elements.username.value.trim() || null,
  };

  if (values.grade && (values.grade < 1 || values.grade > 12)) {
    toast('Khối lớp không hợp lệ.', 'error');
    return;
  }

  const { data, error } = await supabase
    .from('profiles')
    .upsert(values, { onConflict: 'id' })
    .select()
    .single();

  if (error) {
    toast(error.message, 'error');
    return;
  }

  state.profile = data;

  // Giữ khối lớp trong metadata để khôi phục nếu cần.
  await supabase.auth.updateUser({
    data: {
      full_name: values.full_name,
      grade: values.grade,
    },
  });

  toast('Đã cập nhật hồ sơ!', 'success');
  await renderPage();
}

/* =========================================================
   6. ĐĂNG NHẬP / ĐĂNG KÝ
========================================================= */

async function loginWithPassword(event) {
  event.preventDefault();

  const form = event.currentTarget;

  const { error } = await supabase.auth.signInWithPassword({
    email: form.elements.email.value.trim(),
    password: form.elements.password.value,
  });

  if (error) {
    toast(error.message, 'error');
    return;
  }

  toast('Đăng nhập thành công!', 'success');
}

async function registerAccount(event) {
  event.preventDefault();

  const form = event.currentTarget;

  const fullName = form.elements.full_name.value.trim();
  const email = form.elements.email.value.trim();
  const password = form.elements.password.value;
  const grade = Number(form.elements.grade.value);

  if (!fullName || !grade) {
    toast('Vui lòng nhập họ tên và chọn khối.', 'error');
    return;
  }

  if (password.length < 6) {
    toast('Mật khẩu cần ít nhất 6 ký tự.', 'error');
    return;
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName, grade },
    },
  });

  if (error) {
    toast(error.message, 'error');
    return;
  }

  if (data.user && data.session) {
    const { error: profileError } = await supabase.from('profiles').upsert(
      {
        id: data.user.id,
        full_name: fullName,
        grade,
      },
      { onConflict: 'id' }
    );

    if (profileError) {
      toast(
        'Tài khoản đã tạo nhưng hồ sơ chưa lưu: ' + profileError.message,
        'error'
      );
      return;
    }
  }

  toast(
    'Đã tạo tài khoản. Nếu hệ thống yêu cầu, hãy xác nhận email.',
    'success'
  );
}

async function loginGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });

  if (error) toast(error.message, 'error');
}

async function logout() {
  stopTimer();

  const { error } = await supabase.auth.signOut();

  if (error) {
    toast(error.message, 'error');
    return;
  }

  state.user = null;
  state.profile = null;
  state.role = 'student';
  state.currentAttempt = null;
  state.currentRound = null;
  state.questions = [];
  state.answers = {};
  state.page = 'home';

  await renderPage();
}

/* =========================================================
   7. TẢI LỊCH THI
========================================================= */

async function loadRounds() {
  const { data, error } = await supabase
    .from('exam_rounds')
    .select('*')
    .order('grade')
    .order('round_number');

  if (error) {
    console.error('Load rounds:', error);
    toast('Không tải được lịch thi.', 'error');
    return;
  }

  state.rounds = data || [];
}

/*
  QUY TẮC LỌC KHỐI:

  - Thí sinh: chỉ lấy đúng khối trong profiles.grade.
  - Admin: có bộ lọc khối riêng.
  - Không có khối: không hiển thị đề thi.
*/

function getVisibleRounds() {
  const selectedGrade = getSelectedGrade();

  if (!selectedGrade) return [];

  return state.rounds.filter((round) => Number(round.grade) === selectedGrade);
}

function renderSchedule() {
  if (!state.user) {
    return `
      <section class="card">
        <h2>LỊCH THI ONROSI ACADEMY</h2>
        <p class="muted">Đăng nhập để xem lịch thi theo khối lớp.</p>
        <button class="btn btn-primary" data-page="login">
          Đăng nhập
        </button>
      </section>
    `;
  }

  if (!isAdmin() && !state.profile?.grade) {
    return `
      <section class="card">
        <h2>CHỌN KHỐI LỚP</h2>
        <p class="muted">
          Bạn cần cập nhật khối lớp trước khi xem các vòng thi.
        </p>
        <button class="btn btn-primary" data-page="profile">
          Cập nhật hồ sơ
        </button>
      </section>
    `;
  }

  const selectedGrade = getSelectedGrade();
  const rounds = getVisibleRounds();

  const adminFilter = isAdmin()
    ? `
      <div class="field" style="max-width:260px">
        <label>Chọn khối cần xem</label>
        <select id="schedule-grade">
          <option value="all" ${state.viewGrade === 'all' ? 'selected' : ''}>
            Chọn khối
          </option>
          ${Array.from({ length: 12 }, (_, i) => i + 1)
            .map(
              (n) => `
              <option value="${n}"
                ${Number(state.viewGrade) === n ? 'selected' : ''}>
                Khối ${n}
              </option>
            `
            )
            .join('')}
        </select>
      </div>
    `
    : `
      <span class="badge">KHỐI ${selectedGrade}</span>
    `;

  if (isAdmin() && !selectedGrade) {
    return `
      <section class="card">
        <h2>LỊCH THI ONROSI</h2>
        <p class="muted">Chọn một khối để xem riêng các vòng thi.</p>
        ${adminFilter}
      </section>
    `;
  }

  const groups = [
    {
      name: 'LUYỆN TẬP',
      description: 'Các vòng luyện tập theo khối.',
      items: rounds.filter((r) => !isSpecialRound(r)),
    },
    {
      name: 'THI THỬ',
      description: 'Vòng 20 – đề riêng theo từng lượt thi.',
      items: rounds.filter((r) => Number(r.round_number) === 20),
    },
    {
      name: 'CHUNG KẾT',
      description: 'Vòng 40 – đề riêng theo từng lượt thi.',
      items: rounds.filter((r) => Number(r.round_number) === 40),
    },
  ];

  return `
    <section class="card">
      <div class="row spread">
        <div>
          <h2>LỊCH THI ONROSI</h2>
          <p class="muted">
            Chỉ hiển thị các kỳ thi thuộc Khối ${selectedGrade}.
          </p>
        </div>
        ${adminFilter}
      </div>

      <div class="badge">${
        rounds.length
      } vòng thi của Khối ${selectedGrade}</div>
    </section>

    ${groups
      .map(
        (group) => `
      <section class="card">
        <h2>${group.name}</h2>
        <p class="muted">${group.description}</p>

        ${
          group.items.length
            ? `
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Khối</th>
                      <th>Vòng thi</th>
                      <th>Số câu</th>
                      <th>Thời gian</th>
                      <th>Mở lúc</th>
                      <th>Trạng thái</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${group.items
                      .map(
                        (round) => `
                      <tr>
                        <td>Khối ${round.grade}</td>
                        <td>${escapeHTML(getRoundLabel(round))}</td>
                        <td>${round.question_count}</td>
                        <td>${round.duration_minutes} phút</td>
                        <td>${formatDate(round.opens_at)}</td>
                        <td>${escapeHTML(getRoundStatus(round))}</td>
                        <td>
                          <button
                            class="btn btn-primary"
                            data-action="start-round"
                            data-id="${escapeHTML(round.id)}"
                            ${!round.is_published ? 'disabled' : ''}
                          >Vào thi</button>
                        </td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            `
            : '<div class="empty">Chưa có vòng thi thuộc nhóm này.</div>'
        }
      </section>
    `
      )
      .join('')}
  `;
}

/* =========================================================
   8. TRANG CHỦ
========================================================= */

function renderHome() {
  return `
    <section class="hero">
      <div class="hero-symbols">∫ Σ π</div>
      <div class="badge">✦ XUÂN TRI THỨC – VẠN ĐIỀU MAY ✦</div>

      <h1>ONROSI ACADEMY</h1>
      <div class="gold-line"></div>

      <h2 class="hero-tagline">
        Chinh phục tri thức.<br>
        Khẳng định tài năng.
      </h2>

      <p class="hero-subtitle">
        Tri thức hội tụ – Tài năng cùng tỏa sáng
      </p>

      <div class="row" style="justify-content:center;margin-top:25px">
        <button class="btn btn-primary" data-page="schedule">
          Khám phá lịch thi
        </button>

        ${
          !state.user
            ? '<button class="btn" data-page="login">Đăng nhập / Đăng ký</button>'
            : ''
        }
      </div>
    </section>

    ${state.user ? renderProfileSummary() : ''}

    <section class="grid" style="margin-top:22px">
      <div class="card">
        <h3>01 — Luyện tập</h3>
        <p class="muted">Rèn luyện kiến thức qua các vòng thi.</p>
      </div>

      <div class="card">
        <h3>02 — Thi thử</h3>
        <p class="muted">Vòng 20 với đề riêng cho từng thí sinh.</p>
      </div>

      <div class="card">
        <h3>03 — Chung kết</h3>
        <p class="muted">Vòng 40 – thử thách tổng hợp kiến thức.</p>
      </div>
    </section>
  `;
}

function renderProfileSummary() {
  const p = state.profile || {};

  return `
    <section class="card">
      <div class="row spread">
        <h2>HỒ SƠ THÍ SINH</h2>
        <button class="btn" data-page="profile">Chỉnh sửa</button>
      </div>

      <div class="grid">
        <div class="profile-line">
          <span class="muted">Họ và tên</span>
          <div>${escapeHTML(p.full_name || 'Chưa cập nhật')}</div>
        </div>

        <div class="profile-line">
          <span class="muted">Email</span>
          <div>${escapeHTML(state.user.email || '')}</div>
        </div>

        <div class="profile-line">
          <span class="muted">Số điện thoại</span>
          <div>${escapeHTML(p.phone || 'Chưa cập nhật')}</div>
        </div>

        <div class="profile-line">
          <span class="muted">Khối lớp</span>
          <div>${p.grade ? `Khối ${p.grade}` : 'Chưa cập nhật'}</div>
        </div>

        <div class="profile-line">
          <span class="muted">Khu vực</span>
          <div>${escapeHTML(p.location || 'Chưa cập nhật')}</div>
        </div>

        <div class="profile-line">
          <span class="muted">Vai trò</span>
          <div>${escapeHTML(state.role)}</div>
        </div>
      </div>
    </section>
  `;
}

/* =========================================================
   9. TRANG HỒ SƠ
========================================================= */

function renderProfile() {
  if (!state.user) return renderLogin();

  const p = state.profile || {};

  return `
    <section class="card">
      <h2>THÔNG TIN TÀI KHOẢN</h2>

      <form id="profile-form">
        <div class="field">
          <label>Họ và tên</label>
          <input name="full_name" required
            value="${escapeHTML(p.full_name || '')}">
        </div>

        <div class="field">
          <label>Email</label>
          <input value="${escapeHTML(state.user.email || '')}" disabled>
        </div>

        <div class="field">
          <label>Khối lớp</label>
          <select name="grade" required>
            <option value="">Chọn khối</option>
            ${Array.from({ length: 12 }, (_, i) => i + 1)
              .map(
                (n) => `
                <option value="${n}"
                  ${Number(p.grade) === n ? 'selected' : ''}>
                  Khối ${n}
                </option>
              `
              )
              .join('')}
          </select>
        </div>

        <div class="field">
          <label>Số điện thoại</label>
          <input name="phone" value="${escapeHTML(p.phone || '')}">
        </div>

        <div class="field">
          <label>Khu vực</label>
          <input name="location" value="${escapeHTML(p.location || '')}">
        </div>

        <div class="field">
          <label>Tên người dùng</label>
          <input name="username" value="${escapeHTML(p.username || '')}">
        </div>

        <button class="btn btn-primary" type="submit">Lưu hồ sơ</button>
      </form>
    </section>
  `;
}

/* =========================================================
   10. ĐĂNG NHẬP / ĐĂNG KÝ
========================================================= */

function renderLogin() {
  return `
    <section class="auth-box">
      <div class="card">
        <h2>ĐĂNG NHẬP ONROSI</h2>

        <form id="login-form">
          <div class="field">
            <label>Email</label>
            <input name="email" type="email" required>
          </div>

          <div class="field">
            <label>Mật khẩu</label>
            <input name="password" type="password" required>
          </div>

          <button class="btn btn-primary" type="submit" style="width:100%">
            Đăng nhập
          </button>
        </form>

        <div class="gold-line"></div>

        <button class="btn" data-action="google-login" style="width:100%">
          Tiếp tục với Google
        </button>
      </div>

      <div class="card">
        <h2>TẠO TÀI KHOẢN THÍ SINH</h2>

        <form id="register-form">
          <div class="field">
            <label>Họ và tên</label>
            <input name="full_name" required>
          </div>

          <div class="field">
            <label>Email</label>
            <input name="email" type="email" required>
          </div>

          <div class="field">
            <label>Mật khẩu</label>
            <input name="password" type="password" required minlength="6">
          </div>

          <div class="field">
            <label>Khối lớp</label>
            <select name="grade" required>
              <option value="">Chọn khối</option>
              ${Array.from({ length: 12 }, (_, i) => i + 1)
                .map((n) => `<option value="${n}">Khối ${n}</option>`)
                .join('')}
            </select>
          </div>

          <button class="btn btn-primary" type="submit" style="width:100%">
            Đăng ký thí sinh
          </button>
        </form>
      </div>
    </section>
  `;
}

/* =========================================================
   11. NGÂN HÀNG CÂU HỎI
========================================================= */

async function loadQuestionBank() {
  if (!isAdmin()) return;

  const { data, error } = await supabase
    .from('question_bank')
    .select(
      `
      *,
      question_bank_keys (
        correct_answer,
        explanation
      )
    `
    )
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Load question bank:', error);
    toast('Không tải được ngân hàng câu hỏi.', 'error');
    return;
  }

  state.bankQuestions = data || [];
}

function renderBank() {
  if (!isAdmin()) {
    return '<section class="card">Bạn không có quyền truy cập.</section>';
  }

  const counts = Array.from({ length: 12 }, (_, i) => {
    const grade = i + 1;
    const items = state.bankQuestions.filter(
      (q) => Number(q.grade) === grade && q.is_active
    );

    return {
      grade,
      normal: items.filter((q) => !q.is_critical).length,
      critical: items.filter((q) => q.is_critical).length,
    };
  });

  return `
    <section class="card">
      <h2>NGÂN HÀNG CÂU HỎI ONROSI</h2>
      <p class="muted">
        Quản lý câu hỏi theo khối, môn học, chủ đề và mức độ.
      </p>

      <div class="grid">
        ${counts
          .map(
            (item) => `
          <div class="card">
            <h3>Khối ${item.grade}</h3>
            <p>Câu thường: <strong>${item.normal}</strong></p>
            <p>Câu điểm liệt: <strong>${item.critical}</strong></p>
          </div>
        `
          )
          .join('')}
      </div>

      <p class="muted">
        Đề luyện tập cần 10 câu thường và 1 câu điểm liệt.
        Thi thử cần 20 câu thường và 1 câu điểm liệt.
        Chung kết cần 40 câu thường và 1 câu điểm liệt.
      </p>
    </section>

    <section class="card">
      <h2>THÊM CÂU HỎI</h2>

      <form id="bank-form">
        <div class="grid">
          <div class="field">
            <label>Khối</label>
            <select name="grade" required>
              ${Array.from({ length: 12 }, (_, i) => i + 1)
                .map((n) => `<option value="${n}">Khối ${n}</option>`)
                .join('')}
            </select>
          </div>

          <div class="field">
            <label>Môn học</label>
            <select name="subject">
              <option>Toán học</option>
              <option>Tiếng Việt</option>
              <option>Tiếng Anh</option>
              <option>Khoa học</option>
              <option>Tin học</option>
              <option>Kiến thức tổng hợp</option>
            </select>
          </div>

          <div class="field">
            <label>Chủ đề</label>
            <input name="topic" required placeholder="Ví dụ: Phép cộng">
          </div>

          <div class="field">
            <label>Mức độ</label>
            <select name="difficulty">
              <option>Nhận biết</option>
              <option>Thông hiểu</option>
              <option>Vận dụng</option>
              <option>Vận dụng cao</option>
            </select>
          </div>

          <div class="field">
            <label>Loại câu hỏi</label>
            <select name="question_type">
              <option value="multiple_choice">Trắc nghiệm</option>
              <option value="short_answer">Trả lời ngắn</option>
            </select>
          </div>

          <div class="field">
            <label>Điểm</label>
            <input name="points" type="number" min="0.1"
              step="0.1" value="1">
          </div>
        </div>

        <div class="field">
          <label>Nội dung câu hỏi</label>
          <textarea name="question_text" required></textarea>
        </div>

        <div class="field">
          <label>Các phương án (mỗi dòng một phương án)</label>
          <textarea name="options"
            placeholder="A. ...&#10;B. ...&#10;C. ...&#10;D. ..."></textarea>
        </div>

        <div class="field">
          <label>Đáp án chính xác</label>
          <input name="correct_answer" required placeholder="A hoặc 12">
        </div>

        <div class="field">
          <label>Giải thích đáp án</label>
          <textarea name="explanation"></textarea>
        </div>

        <div class="field">
          <label>
            <input type="checkbox" name="is_critical">
            Đây là CÂU ĐIỂM LIỆT
          </label>
        </div>

        <button class="btn btn-primary" type="submit">
          Thêm câu hỏi vào ngân hàng
        </button>
      </form>
    </section>

    <section class="card">
      <h2>DANH SÁCH CÂU HỎI</h2>

      <div class="grid">
        <div class="field">
          <label>Lọc khối</label>
          <select id="bank-grade-filter">
            <option value="all">Tất cả</option>
            ${Array.from({ length: 12 }, (_, i) => i + 1)
              .map((n) => `<option value="${n}">Khối ${n}</option>`)
              .join('')}
          </select>
        </div>

        <div class="field">
          <label>Tìm nội dung</label>
          <input id="bank-search" placeholder="Nhập từ khóa...">
        </div>
      </div>

      <div id="bank-list">
        ${renderBankList(state.bankQuestions)}
      </div>
    </section>
  `;
}

function renderBankList(questions) {
  if (!questions.length) {
    return '<div class="empty">Chưa có câu hỏi.</div>';
  }

  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Khối</th>
            <th>Môn</th>
            <th>Chủ đề</th>
            <th>Mức độ</th>
            <th>Loại</th>
            <th>Điểm liệt</th>
            <th>Trạng thái</th>
            <th></th>
          </tr>
        </thead>

        <tbody>
          ${questions
            .map(
              (q) => `
            <tr>
              <td>${q.grade}</td>
              <td>${escapeHTML(q.subject)}</td>
              <td>${escapeHTML(q.topic)}</td>
              <td>${escapeHTML(q.difficulty)}</td>
              <td>${
                q.question_type === 'multiple_choice'
                  ? 'Trắc nghiệm'
                  : 'Trả lời ngắn'
              }</td>
              <td>${q.is_critical ? 'Có' : 'Không'}</td>
              <td>${q.is_active ? 'Đang dùng' : 'Đã ẩn'}</td>
              <td>
                <button
                  class="btn"
                  data-action="toggle-question"
                  data-id="${escapeHTML(q.id)}"
                  data-active="${q.is_active}"
                >${q.is_active ? 'Ẩn' : 'Kích hoạt'}</button>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function saveBankQuestion(event) {
  event.preventDefault();

  if (!isAdmin()) return;

  const form = event.currentTarget;
  const grade = Number(form.elements.grade.value);
  const type = form.elements.question_type.value;
  const isCritical = form.elements.is_critical.checked;

  let options = [];

  if (type === 'multiple_choice') {
    options = form.elements.options.value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, index) => ({
        label: String.fromCharCode(65 + index),
        text: line.replace(/^[A-Da-d][.)]\s*/, ''),
      }));

    if (options.length < 2) {
      toast('Câu trắc nghiệm cần ít nhất 2 phương án.', 'error');
      return;
    }
  }

  const payload = {
    grade,
    subject: form.elements.subject.value,
    topic: form.elements.topic.value.trim(),
    difficulty: form.elements.difficulty.value,
    question_type: type,
    question_text: form.elements.question_text.value.trim(),
    options,
    points: Number(form.elements.points.value || 1),
    is_critical: isCritical,
    is_active: true,
    created_by: state.user.id,
  };

  const { data: question, error } = await supabase
    .from('question_bank')
    .insert(payload)
    .select()
    .single();

  if (error) {
    toast(error.message, 'error');
    return;
  }

  const { error: keyError } = await supabase.from('question_bank_keys').insert({
    question_id: question.id,
    correct_answer: form.elements.correct_answer.value.trim(),
    explanation: form.elements.explanation.value.trim(),
  });

  if (keyError) {
    toast(
      'Câu hỏi đã được tạo nhưng chưa lưu đáp án: ' + keyError.message,
      'error'
    );
    return;
  }

  toast('Đã thêm câu hỏi và đáp án!', 'success');
  await loadQuestionBank();
  await renderPage();
}

async function toggleQuestion(id, active) {
  if (!isAdmin()) return;

  const { error } = await supabase
    .from('question_bank')
    .update({ is_active: !active })
    .eq('id', id);

  if (error) {
    toast(error.message, 'error');
    return;
  }

  await loadQuestionBank();
  await renderPage();
}

/* =========================================================
   12. TẠO ĐỀ CHUNG - VÒNG LUYỆN TẬP
========================================================= */

async function generateSharedExam(roundId) {
  if (!isAdmin()) return;

  const round = state.rounds.find((item) => item.id === roundId);

  if (!round || isSpecialRound(round)) {
    toast('Chỉ tạo đề chung cho vòng luyện tập.', 'error');
    return;
  }

  const { data, error } = await supabase.rpc('generate_onrosi_exam_questions', {
    p_round_id: roundId,
  });

  if (error) {
    toast(error.message, 'error');
    return;
  }

  if (data?.ok) {
    toast(data.message || 'Đã tạo đề thành công!', 'success');
  } else {
    toast(data?.message || 'Không thể tạo đề.', 'error');
  }
}

/* =========================================================
   13. BẮT ĐẦU BÀI THI
========================================================= */

async function startRound(roundId) {
  if (!state.user) {
    state.page = 'login';
    await renderPage();
    toast('Bạn cần đăng nhập trước khi thi.');
    return;
  }

  if (!state.profile?.grade && !isAdmin()) {
    state.page = 'profile';
    await renderPage();
    toast('Hãy chọn khối lớp trước khi thi.', 'error');
    return;
  }

  const round = state.rounds.find((item) => item.id === roundId);

  if (!round) {
    toast('Không tìm thấy vòng thi.', 'error');
    return;
  }

  // Chặn tuyệt đối việc vào nhầm khối.
  if (!isAdmin() && Number(round.grade) !== Number(state.profile.grade)) {
    toast('Vòng thi này không thuộc khối lớp của bạn.', 'error');
    return;
  }

  if (!round.is_published) {
    toast('Vòng thi chưa được xuất bản.', 'error');
    return;
  }

  const now = Date.now();
  const opens = round.opens_at ? new Date(round.opens_at).getTime() : null;

  const starts = round.starts_at ? new Date(round.starts_at).getTime() : null;

  if (opens && now < opens) {
    toast(`Vòng thi mở lúc ${formatDate(round.opens_at)}.`, 'error');
    return;
  }

  if (starts && now < starts) {
    toast(`Vòng thi bắt đầu lúc ${formatDate(round.starts_at)}.`, 'error');
    return;
  }

  // Kiểm tra đề chung trước khi tạo attempt.
  let sharedQuestions = [];

  if (!isSpecialRound(round)) {
    const { data, error } = await supabase
      .from('exam_questions')
      .select(
        `
        id,
        round_id,
        question_number,
        question_type,
        question_text,
        options,
        points,
        grade,
        subject,
        topic,
        difficulty,
        is_critical
      `
      )
      .eq('round_id', round.id)
      .order('question_number');

    if (error) {
      toast(error.message, 'error');
      return;
    }

    sharedQuestions = data || [];

    const criticalCount = sharedQuestions.filter((q) => q.is_critical).length;

    if (
      sharedQuestions.length !== Number(round.question_count) ||
      criticalCount !== 1
    ) {
      toast(
        `Đề Khối ${round.grade} chưa hoàn chỉnh: cần ${round.question_count} câu và đúng 1 câu điểm liệt.`,
        'error'
      );
      return;
    }
  }

  // Tạo lượt thi sau khi đã xác nhận đề chung hợp lệ.
  const { data: attempt, error: attemptError } = await supabase
    .from('attempts')
    .insert({
      user_id: state.user.id,
      round_id: round.id,
      status: 'in_progress',
    })
    .select()
    .single();

  if (attemptError) {
    toast(attemptError.message, 'error');
    return;
  }

  state.currentRound = round;
  state.currentAttempt = attempt;
  state.answers = {};
  state.questionIndex = 0;

  if (isSpecialRound(round)) {
    const { data, error } = await supabase.rpc('prepare_attempt_exam', {
      p_attempt_id: attempt.id,
    });

    if (error) {
      await cancelAttempt(attempt.id);
      toast(error.message, 'error');
      return;
    }

    state.questions = data?.questions || [];
  } else {
    state.questions = sharedQuestions;
  }

  const criticalCount = state.questions.filter((q) => q.is_critical).length;

  if (
    state.questions.length !== Number(round.question_count) ||
    criticalCount !== 1
  ) {
    await cancelAttempt(attempt.id);

    state.currentAttempt = null;
    state.currentRound = null;
    state.questions = [];

    toast('Đề thi không đủ câu hoặc không có đúng một câu điểm liệt.', 'error');
    return;
  }

  state.remainingSeconds = Number(round.duration_minutes) * 60;
  state.page = 'exam';

  await renderPage();
  startTimer();
  logExamActivity('exam_started', `Bắt đầu ${getRoundLabel(round)}.`);
}

async function cancelAttempt(attemptId) {
  const { error } = await supabase
    .from('attempts')
    .update({ status: 'cancelled' })
    .eq('id', attemptId);

  if (error) console.warn('Cancel attempt:', error.message);
}

/* =========================================================
   14. KHÔI PHỤC BÀI THI
========================================================= */

async function recoverActiveAttempt() {
  if (!state.user) return;

  const { data: attempt, error } = await supabase
    .from('attempts')
    .select('*')
    .eq('user_id', state.user.id)
    .eq('status', 'in_progress')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !attempt) return;

  const round = state.rounds.find((item) => item.id === attempt.round_id);

  if (!round) return;

  if (!isAdmin() && Number(round.grade) !== Number(state.profile?.grade)) {
    toast('Lượt thi đang mở không thuộc khối lớp hiện tại.', 'error');
    return;
  }

  state.currentRound = round;
  state.currentAttempt = attempt;

  if (isSpecialRound(round)) {
    const { data, error } = await supabase.rpc('prepare_attempt_exam', {
      p_attempt_id: attempt.id,
    });

    if (error) {
      toast(error.message, 'error');
      return;
    }

    state.questions = data?.questions || [];
  } else {
    const { data, error } = await supabase
      .from('exam_questions')
      .select(
        `
        id,
        round_id,
        question_number,
        question_type,
        question_text,
        options,
        points,
        grade,
        subject,
        topic,
        difficulty,
        is_critical
      `
      )
      .eq('round_id', round.id)
      .order('question_number');

    if (error) {
      toast(error.message, 'error');
      return;
    }

    state.questions = data || [];
  }

  if (
    state.questions.length !== Number(round.question_count) ||
    state.questions.filter((q) => q.is_critical).length !== 1
  ) {
    toast('Không thể khôi phục vì đề thi chưa hoàn chỉnh.', 'error');
    return;
  }

  restoreLocalAnswers();

  const started = new Date(attempt.started_at).getTime();
  const elapsed = Math.floor((Date.now() - started) / 1000);

  state.remainingSeconds = Math.max(
    0,
    Number(round.duration_minutes) * 60 - elapsed
  );

  state.questionIndex = 0;
  state.page = 'exam';

  await renderPage();
  startTimer();
}

/* =========================================================
   15. GHI NHẬN HOẠT ĐỘNG
========================================================= */

async function logExamActivity(eventType, details = '') {
  if (!state.user || !state.currentAttempt) return;

  const { error } = await supabase.from('monitor_events').insert({
    user_id: state.user.id,
    room_code: state.currentAttempt.room_code || 'ONROSI',
    machine_code: 'ONR-001',
    event_type: eventType,
    details,
  });

  if (error) {
    console.warn('Không ghi được hoạt động:', error.message);
  }
}

function attachActivityListeners() {
  window.removeEventListener('blur', handleWindowBlur);
  document.removeEventListener('visibilitychange', handleVisibilityChange);

  window.addEventListener('blur', handleWindowBlur);
  document.addEventListener('visibilitychange', handleVisibilityChange);
}

function handleWindowBlur() {
  if (state.page === 'exam') {
    logExamActivity('window_blur', 'Cửa sổ trình duyệt mất tiêu điểm.');
  }
}

function handleVisibilityChange() {
  if (state.page !== 'exam') return;

  if (document.hidden) {
    logExamActivity('tab_hidden', 'Thí sinh chuyển khỏi tab bài thi.');
  } else {
    logExamActivity('tab_visible', 'Thí sinh quay lại tab bài thi.');
  }
}

/* =========================================================
   16. ĐỒNG HỒ
========================================================= */

function startTimer() {
  stopTimer();

  if (state.remainingSeconds <= 0) {
    submitExam(true);
    return;
  }

  state.timer = setInterval(() => {
    state.remainingSeconds = Math.max(0, state.remainingSeconds - 1);

    const timer = $('#exam-timer');

    if (timer) {
      timer.textContent = formatDuration(state.remainingSeconds);
    }

    if (state.remainingSeconds <= 0) {
      stopTimer();
      submitExam(true);
    }
  }, 1000);
}

function stopTimer() {
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
}

/* =========================================================
   17. HIỂN THỊ CÂU HỎI
========================================================= */

function renderExam() {
  const round = state.currentRound;
  const questions = state.questions;

  if (!round || !questions.length) {
    return '<section class="card">Không có câu hỏi để hiển thị.</section>';
  }

  const question = questions[state.questionIndex];

  if (!question) {
    return '<section class="card">Không tìm thấy câu hỏi.</section>';
  }

  const options = Array.isArray(question.options) ? question.options : [];

  const answer = state.answers[question.id] || '';

  return `
    <div class="exam-top">
      <div class="row spread">
        <div>
          <strong class="gold">ONROSI ACADEMY</strong>
          <div class="muted">
            Khối ${round.grade} · ${escapeHTML(round.title)}
          </div>
        </div>

        <div class="timer" id="exam-timer">
          ${formatDuration(state.remainingSeconds)}
        </div>
      </div>

      <div class="row spread muted" style="margin-top:10px">
        <span>
          Đã trả lời: ${answeredCount()}/${questions.length}
        </span>
        <span>${round.duration_minutes} phút</span>
      </div>
    </div>

    <section class="card">
      <div class="row spread">
        <h2>PHIẾU TRẢ LỜI</h2>
        <span class="badge">
          Câu ${state.questionIndex + 1}/${questions.length}
        </span>
      </div>

      <div class="question-nav">
        ${questions
          .map(
            (q, index) => `
          <button
            data-action="question-jump"
            data-index="${index}"
            class="
              ${String(state.answers[q.id] ?? '').trim() ? 'done' : ''}
              ${index === state.questionIndex ? 'current' : ''}
            "
          >${index + 1}</button>
        `
          )
          .join('')}
      </div>

      <div class="question-card">
        <div class="row spread">
          <span class="badge">
            Câu ${question.question_number || state.questionIndex + 1}
          </span>
          <span class="muted">
            ${escapeHTML(question.subject || 'Toán học')}
          </span>
        </div>

        ${question.is_critical ? '<p class="badge">CÂU ĐIỂM LIỆT</p>' : ''}

        <div class="question-text" style="margin:20px 0">
          ${escapeHTML(question.question_text || '')}
        </div>

        ${
          options.length
            ? `
              <div>
                ${options
                  .map((option, index) => {
                    const label =
                      option.label || String.fromCharCode(65 + index);

                    const text =
                      typeof option === 'string' ? option : option.text || '';

                    return `
                    <label class="option ${answer === label ? 'selected' : ''}">
                      <input
                        type="radio"
                        name="exam-answer"
                        value="${escapeHTML(label)}"
                        ${answer === label ? 'checked' : ''}
                      >
                      <strong>${escapeHTML(label)}.</strong>
                      ${escapeHTML(text)}
                    </label>
                  `;
                  })
                  .join('')}
              </div>
            `
            : `
              <div class="field">
                <label>Nhập câu trả lời</label>
                <math-field
                  id="short-answer"
                  virtual-keyboard-mode="onfocus"
                >${escapeHTML(answer)}</math-field>
              </div>
            `
        }
      </div>

      <div class="row spread">
        <button
          class="btn"
          data-action="previous-question"
          ${state.questionIndex === 0 ? 'disabled' : ''}
        >← Câu trước</button>

        ${
          state.questionIndex < questions.length - 1
            ? `
              <button class="btn btn-primary"
                data-action="next-question">
                Câu tiếp theo →
              </button>
            `
            : `
              <button class="btn btn-primary"
                data-action="submit-exam">
                NỘP BÀI
              </button>
            `
        }
      </div>
    </section>
  `;
}

function setAnswer(questionId, value) {
  state.answers[questionId] = value;
  saveLocalAnswers();
}

/* =========================================================
   18. NỘP BÀI VÀ CHẤM ĐIỂM
========================================================= */

async function submitExam(autoSubmit = false) {
  if (!state.currentAttempt || state.isSubmitting) return;

  if (!autoSubmit) {
    const confirmed = window.confirm(
      `Bạn đã trả lời ${answeredCount()}/${
        state.questions.length
      } câu. Nộp bài ngay?`
    );

    if (!confirmed) return;
  }

  state.isSubmitting = true;
  stopTimer();

  const answers = {};

  for (const question of state.questions) {
    answers[question.id] = String(state.answers[question.id] ?? '');
  }

  const attemptId = state.currentAttempt.id;
  const round = state.currentRound;

  const { data, error } = await supabase.rpc('submit_onrosi_exam', {
    p_attempt_id: attemptId,
    p_answers: answers,
  });

  state.isSubmitting = false;

  if (error) {
    toast(error.message, 'error');

    if (state.remainingSeconds > 0) {
      startTimer();
    }

    return;
  }

  clearLocalAnswers();

  state.page = 'result';
  state.currentAttempt = null;
  state.currentRound = null;
  state.questions = [];
  state.answers = {};

  renderResult(data, round);
}

function getAward(score, criticalPassed) {
  if (!criticalPassed) {
    return {
      rank: 'KHÔNG ĐẠT',
      prize: 'Không đủ điều kiện xếp hạng',
    };
  }

  if (score >= 90) {
    return {
      rank: 'A1',
      prize: '1.000.000₫ + ONROSI PREMIUM VIP',
    };
  }

  if (score >= 80) {
    return { rank: 'A2', prize: '500.000₫' };
  }

  if (score >= 70) {
    return { rank: 'A3', prize: '200.000₫' };
  }

  if (score >= 60) {
    return {
      rank: 'A4',
      prize: '100.000₫ + ONROSI PREMIUM VIP',
    };
  }

  return {
    rank: 'CHƯA XẾP HẠNG',
    prize: 'Tiếp tục luyện tập',
  };
}

function renderResult(result, round) {
  const score = Number(result?.score || 0);
  const criticalPassed = Boolean(result?.critical_passed);
  const award = getAward(score, criticalPassed);

  renderShell(`
    <section class="hero">
      <div class="hero-symbols">∫ Σ π</div>

      <h1>KẾT QUẢ BÀI THI</h1>
      <div class="gold-line"></div>

      <p>
        ${escapeHTML(state.profile?.full_name || state.user?.email || '')}
      </p>

      <p class="badge">
        Khối ${round?.grade || state.profile?.grade || ''}
      </p>

      <h1 style="font-size:70px">${score.toFixed(2)}</h1>
      <p>Điểm số</p>

      <div class="badge">Ứng với: ${escapeHTML(award.rank)}</div>
      <p class="gold">${escapeHTML(award.prize)}</p>

      <p>
        Số câu đúng:
        ${result?.correct ?? 0}/${result?.total ?? 0}
      </p>

      <p>
        Câu điểm liệt:
        ${criticalPassed ? 'Đạt' : 'Chưa đạt'}
      </p>

      <p>
        Thời gian làm bài:
        ${formatDuration(result?.duration_seconds || 0)}
      </p>

      <button class="btn btn-primary" data-page="home">
        Trở về trang chủ
      </button>
    </section>
  `);
}

/* =========================================================
   19. GIÁM THỊ - 12 MÁY
========================================================= */

async function loadMonitorData() {
  if (!isAdmin() && !isInvigilator()) return;

  const { data: attempts, error } = await supabase
    .from('attempts')
    .select(
      `
      id,
      user_id,
      round_id,
      room_code,
      started_at,
      submitted_at,
      status,
      total_score
    `
    )
    .order('started_at', { ascending: false })
    .limit(100);

  if (error) {
    console.warn('Monitor attempts:', error.message);
  }

  state.monitorAttempts = attempts || [];

  const { data: events, error: eventError } = await supabase
    .from('monitor_events')
    .select('*')
    .order('event_time', { ascending: false })
    .limit(100);

  if (eventError) {
    console.warn('Monitor events:', eventError.message);
  } else {
    state.monitorEvents = events || [];
  }
}

function renderMonitor() {
  if (!isAdmin() && !isInvigilator()) {
    return '<section class="card">Bạn không có quyền giám thị.</section>';
  }

  const active = state.monitorAttempts.filter(
    (attempt) => attempt.status === 'in_progress'
  );

  return `
    <section class="card">
      <div class="row spread">
        <div>
          <h2>ONROSI AI EXAM MONITOR</h2>
          <p class="muted">Bảng quản lý 12 vị trí máy thi.</p>
        </div>

        <button class="btn" data-action="refresh-monitor">
          Làm mới
        </button>
      </div>

      <div class="grid">
        <div class="card">
          <h3>${active.length}</h3>
          <p class="muted">Lượt thi đang hoạt động</p>
        </div>

        <div class="card">
          <h3>12</h3>
          <p class="muted">Vị trí máy</p>
        </div>

        <div class="card">
          <h3>${state.monitorEvents.length}</h3>
          <p class="muted">Sự kiện đã ghi nhận</p>
        </div>
      </div>

      <div class="monitor-grid">
        ${Array.from({ length: 12 }, (_, index) => {
          const number = index + 1;
          const machine = `ONR-${String(number).padStart(3, '0')}`;

          return `
            <div class="monitor-slot">
              <div class="symbol">
                ${['∫', 'Σ', 'π'][index % 3]}
              </div>
              <strong>${machine}</strong>
              <small>MÁY TRỐNG</small>
            </div>
          `;
        }).join('')}
      </div>

      <p class="muted" style="margin-top:15px">
        Đây là 12 vị trí máy hiển thị. Luồng hình ảnh trực tiếp
        chưa được kết nối trong phiên bản này.
      </p>
    </section>

    <section class="card">
      <h2>LỊCH SỬ HOẠT ĐỘNG</h2>

      ${
        state.monitorEvents.length
          ? `
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Thời gian</th>
                    <th>Mã máy</th>
                    <th>Sự kiện</th>
                    <th>Chi tiết</th>
                  </tr>
                </thead>

                <tbody>
                  ${state.monitorEvents
                    .map(
                      (event) => `
                    <tr>
                      <td>${formatDate(event.event_time)}</td>
                      <td>${escapeHTML(event.machine_code || '')}</td>
                      <td>${escapeHTML(event.event_type || '')}</td>
                      <td>${escapeHTML(event.details || '')}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
          : '<div class="empty">Chưa có sự kiện.</div>'
      }
    </section>
  `;
}

/* =========================================================
   20. QUẢN LÝ ĐỀ THI
========================================================= */

function renderAdminRounds() {
  if (!isAdmin()) return '';

  const grade = getSelectedGrade();

  if (!grade) {
    return `
      <section class="card">
        <h2>QUẢN LÝ ĐỀ THI</h2>
        <p class="muted">Chọn một khối trong bộ lọc lịch thi để quản lý đề.</p>
      </section>
    `;
  }

  const rounds = state.rounds.filter((round) => Number(round.grade) === grade);

  return `
    <section class="card">
      <h2>QUẢN LÝ ĐỀ THI — KHỐI ${grade}</h2>

      <p class="muted">
        Vòng luyện tập sử dụng đề chung.
        Vòng 20 và 40 tạo đề riêng cho từng lượt thi.
      </p>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Khối</th>
              <th>Vòng</th>
              <th>Số câu</th>
              <th>Trạng thái</th>
              <th></th>
            </tr>
          </thead>

          <tbody>
            ${rounds
              .map(
                (round) => `
              <tr>
                <td>${round.grade}</td>
                <td>${escapeHTML(round.title)}</td>
                <td>${round.question_count}</td>
                <td>
                  ${round.is_published ? 'Đã xuất bản' : 'Chưa xuất bản'}
                </td>
                <td>
                  ${
                    isSpecialRound(round)
                      ? '<span class="badge">Đề riêng từng lượt</span>'
                      : `
                        <button
                          class="btn"
                          data-action="generate-shared"
                          data-id="${escapeHTML(round.id)}"
                        >Tạo đề chung</button>
                      `
                  }
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

/* =========================================================
   21. ĐIỀU HƯỚNG TRANG
========================================================= */

async function renderPage() {
  if (state.page === 'exam') {
    renderShell(renderExam());
    return;
  }

  let content = '';

  switch (state.page) {
    case 'home':
      content = renderHome();
      break;

    case 'schedule':
      content = renderSchedule();

      if (isAdmin()) {
        content += renderAdminRounds();
      }
      break;

    case 'profile':
      content = renderProfile();
      break;

    case 'login':
      content = renderLogin();
      break;

    case 'bank':
      content = renderBank();
      break;

    case 'monitor':
      content = renderMonitor();
      break;

    default:
      content = renderHome();
  }

  renderShell(content);
}

/* =========================================================
   22. SỰ KIỆN GIAO DIỆN
========================================================= */

document.addEventListener('click', async (event) => {
  const pageButton = event.target.closest('[data-page]');

  if (pageButton) {
    state.page = pageButton.dataset.page;

    if (state.page === 'bank') {
      await loadQuestionBank();
    }

    if (state.page === 'monitor') {
      await loadMonitorData();
    }

    await renderPage();
    return;
  }

  const actionButton = event.target.closest('[data-action]');

  if (!actionButton) return;

  const action = actionButton.dataset.action;

  if (action === 'logout') {
    await logout();
    return;
  }

  if (action === 'google-login') {
    await loginGoogle();
    return;
  }

  if (action === 'start-round') {
    await startRound(actionButton.dataset.id);
    return;
  }

  if (action === 'generate-shared') {
    await generateSharedExam(actionButton.dataset.id);
    return;
  }

  if (action === 'toggle-question') {
    await toggleQuestion(
      actionButton.dataset.id,
      actionButton.dataset.active === 'true'
    );
    return;
  }

  if (action === 'refresh-monitor') {
    await loadMonitorData();
    await renderPage();
    return;
  }

  if (action === 'previous-question') {
    state.questionIndex = Math.max(0, state.questionIndex - 1);
    await renderPage();
    return;
  }

  if (action === 'next-question') {
    state.questionIndex = Math.min(
      state.questions.length - 1,
      state.questionIndex + 1
    );

    await renderPage();
    return;
  }

  if (action === 'question-jump') {
    state.questionIndex = Number(actionButton.dataset.index);
    await renderPage();
    return;
  }

  if (action === 'submit-exam') {
    await submitExam(false);
  }
});

document.addEventListener('change', async (event) => {
  if (event.target.id === 'schedule-grade') {
    state.viewGrade = event.target.value;
    await renderPage();
    return;
  }

  if (event.target.name === 'exam-answer') {
    const question = state.questions[state.questionIndex];

    if (question) {
      setAnswer(question.id, event.target.value);
      await renderPage();
    }
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'short-answer') {
    const question = state.questions[state.questionIndex];

    if (question) {
      setAnswer(question.id, event.target.value);
    }
  }

  if (
    event.target.id === 'bank-search' ||
    event.target.id === 'bank-grade-filter'
  ) {
    const keyword = ($('#bank-search')?.value || '').toLowerCase();
    const grade = $('#bank-grade-filter')?.value || 'all';

    const filtered = state.bankQuestions.filter((question) => {
      const matchesGrade =
        grade === 'all' || Number(question.grade) === Number(grade);

      const text = String(question.question_text || '').toLowerCase();
      const topic = String(question.topic || '').toLowerCase();

      const matchesKeyword =
        !keyword || text.includes(keyword) || topic.includes(keyword);

      return matchesGrade && matchesKeyword;
    });

    const list = $('#bank-list');

    if (list) {
      list.innerHTML = renderBankList(filtered);
    }
  }
});

document.addEventListener('submit', async (event) => {
  if (event.target.id === 'login-form') {
    await loginWithPassword(event);
    return;
  }

  if (event.target.id === 'register-form') {
    await registerAccount(event);
    return;
  }

  if (event.target.id === 'profile-form') {
    await saveProfile(event);
    return;
  }

  if (event.target.id === 'bank-form') {
    await saveBankQuestion(event);
  }
});

/* =========================================================
   23. KHỞI ĐỘNG ỨNG DỤNG
========================================================= */

async function loadSession() {
  injectStyles();

  state.isLoading = true;

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error) {
    console.error('Get session:', error);
  }

  state.user = session?.user || null;

  if (state.user) {
    await loadProfile();
  }

  await loadRounds();

  if (state.user) {
    await recoverActiveAttempt();
  }

  if (state.page !== 'exam') {
    state.page = 'home';
    await renderPage();
  }

  attachActivityListeners();
  state.isLoading = false;
  authInitialized = true;
}

supabase.auth.onAuthStateChange((_event, session) => {
  if (!authInitialized) return;

  setTimeout(async () => {
    state.user = session?.user || null;

    if (state.user) {
      await loadProfile();
    } else {
      stopTimer();

      state.profile = null;
      state.role = 'student';
      state.currentAttempt = null;
      state.currentRound = null;
      state.questions = [];
      state.answers = {};
      state.page = 'home';
    }

    await loadRounds();

    if (state.page !== 'exam') {
      state.page = 'home';
      await renderPage();
    }
  }, 0);
});

loadSession();
