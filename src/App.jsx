import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Calendar,
  Users,
  CreditCard,
  BookOpen,
  ClipboardCheck,
  Plus,
  Search,
  Filter,
  Check,
  X,
  AlertCircle,
  Edit3,
  Trash2,
  FileImage,
  Download,
  Share2,
  ChevronRight,
  ChevronDown,
  Palette,
  CalendarOff,
  History,
  CheckCircle2,
  Wallet,
  Phone,
  RotateCcw,
  Database,
  Upload,
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  signInWithCustomToken,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  collection,
} from 'firebase/firestore';

// ============================================================================
// ИНИЦИАЛИЗАЦИЯ ОБЛАЧНОЙ СИНХРОНИЗАЦИИ И ЛОКАЛЬНОГО ХРАНИЛИЩА
// ============================================================================

const hasFirebaseConfig =
  typeof __firebase_config !== 'undefined' && Boolean(__firebase_config);
const firebaseConfig = hasFirebaseConfig ? JSON.parse(__firebase_config) : null;
const firebaseApp = firebaseConfig ? initializeApp(firebaseConfig) : null;
const auth = firebaseApp ? getAuth(firebaseApp) : null;
const db = firebaseApp ? getFirestore(firebaseApp) : null;
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

const LOCAL_STORAGE_KEY = 'studio_journal_local_v1';

function readLocalStorageState() {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeLocalStorageState(payload) {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.error('Не удалось сохранить данные в localStorage:', err);
  }
}

// ============================================================================
// КОНСТАНТЫ И СПРАВОЧНИКИ ОБОЗНАЧЕНИЙ ПОСЕЩАЕМОСТИ
// ============================================================================

const MARKS_CONFIG = {
  present: {
    key: 'present',
    symbol: '✓',
    short: 'Был',
    label: 'Был на занятии',
    consequence: 'Списывается 1 занятие',
    deducts: true,
    badgeBg: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    cellBg: 'bg-emerald-50/90 hover:bg-emerald-100 text-emerald-800 border-emerald-200',
    dotColor: 'bg-emerald-500',
  },
  absent: {
    key: 'absent',
    symbol: '×',
    short: 'Пропуск',
    label: 'Пропустил без справки',
    consequence: 'Занятие сгорает (−1)',
    deducts: true,
    badgeBg: 'bg-rose-100 text-rose-800 border-rose-300',
    cellBg: 'bg-rose-50/90 hover:bg-rose-100 text-rose-800 border-rose-200',
    dotColor: 'bg-rose-500',
  },
  sick: {
    key: 'sick',
    symbol: 'Б',
    short: 'Болезнь',
    label: 'Болезнь (есть справка)',
    consequence: 'Занятие сохраняется',
    deducts: false,
    badgeBg: 'bg-amber-100 text-amber-800 border-amber-300',
    cellBg: 'bg-amber-50/90 hover:bg-amber-100 text-amber-800 border-amber-200',
    dotColor: 'bg-amber-500',
  },
  cancelled: {
    key: 'cancelled',
    symbol: 'О',
    short: 'Отмена',
    label: 'Отмена преподавателем',
    consequence: 'Не списывается ни у кого',
    deducts: false,
    badgeBg: 'bg-slate-200 text-slate-700 border-slate-300',
    cellBg: 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300',
    dotColor: 'bg-slate-500',
  },
};

// ============================================================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ФОРМАТИРОВАНИЯ И РАСЧЁТА
// ============================================================================

function generateId(prefix = 'id') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function getTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateShort(isoDate) {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}`;
}

function formatDateFull(isoDate) {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function formatSum(amount) {
  const num = Number(amount) || 0;
  return `${num.toLocaleString('ru-RU')} сум`;
}

// ============================================================================
// ГЛАВНЫЙ КОМПОНЕНТ ПРИЛОЖЕНИЯ
// ============================================================================

export default function App() {
  const [user, setUser] = useState(null);

  // Первичное чтение из памяти браузера (localStorage)
  const initialSaved = useMemo(() => readLocalStorageState(), []);

  // Название студии (редактируемое)
  const [studioName, setStudioName] = useState(
    initialSaved?.studioName || 'Клякса'
  );
  const [isEditingStudioName, setIsEditingStudioName] = useState(false);
  const [studioNameDraft, setStudioNameDraft] = useState(
    initialSaved?.studioName || 'Клякса'
  );

  // Основные коллекции данных (загружаются из localStorage, а при наличии облака синхронизируются с Firestore)
  const [groups, setGroups] = useState(initialSaved?.groups || []);
  const [students, setStudents] = useState(initialSaved?.students || []);
  const [lessons, setLessons] = useState(initialSaved?.lessons || []);
  const [payments, setPayments] = useState(initialSaved?.payments || []);

  // Навигация между разделами
  const [activeTab, setActiveTab] = useState('attendance'); // 'attendance' | 'lessons' | 'students' | 'payments' | 'history'
  const [selectedHistoryStudentId, setSelectedHistoryStudentId] = useState('');

  // Уведомления (toast)
  const [toastMessage, setToastMessage] = useState(null);

  // Модальные окна
  const [lessonModalState, setLessonModalState] = useState({
    open: false,
    lesson: null,
    defaultGroupId: '',
  });
  const [cancelLessonModal, setCancelLessonModal] = useState({
    open: false,
    lesson: null,
  });
  const [studentModalState, setStudentModalState] = useState({
    open: false,
    student: null,
  });
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [paymentModalState, setPaymentModalState] = useState({
    open: false,
    defaultStudentId: '',
  });
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    title: '',
    description: '',
    onConfirm: null,
  });

  // Автоматическое сохранение всех изменений в localStorage браузера
  useEffect(() => {
    writeLocalStorageState({
      studioName,
      groups,
      students,
      lessons,
      payments,
      updatedAt: new Date().toISOString(),
    });
  }, [studioName, groups, students, lessons, payments]);

  // Авторизация Firebase (если доступна среда облачного хранения)
  useEffect(() => {
    if (!auth) return;
    const initAuth = async () => {
      try {
        if (
          typeof __initial_auth_token !== 'undefined' &&
          __initial_auth_token
        ) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error('Ошибка авторизации:', err);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, setUser);
    return () => unsubscribe();
  }, []);

  // Подписка на коллекции в Firestore (при наличии облака)
  useEffect(() => {
    if (!db || !user) return;

    const unsubSettings = onSnapshot(
      doc(db, 'artifacts', appId, 'users', user.uid, 'settings', 'studio'),
      (snap) => {
        if (snap.exists() && snap.data().name) {
          setStudioName(snap.data().name);
          setStudioNameDraft(snap.data().name);
        }
      },
      (err) => console.error('Ошибка чтения настроек:', err)
    );

    const unsubGroups = onSnapshot(
      collection(db, 'artifacts', appId, 'users', user.uid, 'groups'),
      (snap) => {
        setGroups(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => console.error('Ошибка чтения групп:', err)
    );

    const unsubStudents = onSnapshot(
      collection(db, 'artifacts', appId, 'users', user.uid, 'students'),
      (snap) => {
        setStudents(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => console.error('Ошибка чтения учеников:', err)
    );

    const unsubLessons = onSnapshot(
      collection(db, 'artifacts', appId, 'users', user.uid, 'lessons'),
      (snap) => {
        setLessons(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => console.error('Ошибка чтения занятий:', err)
    );

    const unsubPayments = onSnapshot(
      collection(db, 'artifacts', appId, 'users', user.uid, 'payments'),
      (snap) => {
        setPayments(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => console.error('Ошибка чтения оплат:', err)
    );

    return () => {
      unsubSettings();
      unsubGroups();
      unsubStudents();
      unsubLessons();
      unsubPayments();
    };
  }, [user]);

  // Обновление заголовка вкладки браузера
  useEffect(() => {
    document.title = `Студия «${studioName}» — Электронный журнал`;
  }, [studioName]);

  // Автовыбор первого ученика для карточки при появлении учеников
  useEffect(() => {
    if (!selectedHistoryStudentId && students.length > 0) {
      setSelectedHistoryStudentId(students[0].id);
    }
  }, [students, selectedHistoryStudentId]);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const syncDoc = async (collectionName, id, data) => {
    if (!db || !user) return;
    try {
      await setDoc(
        doc(db, 'artifacts', appId, 'users', user.uid, collectionName, id),
        data
      );
    } catch (err) {
      console.error(`Ошибка сохранения (${collectionName}):`, err);
    }
  };

  const removeDoc = async (collectionName, id) => {
    if (!db || !user) return;
    try {
      await deleteDoc(
        doc(db, 'artifacts', appId, 'users', user.uid, collectionName, id)
      );
    } catch (err) {
      console.error(`Ошибка удаления (${collectionName}):`, err);
    }
  };

  // Карта групп для быстрого доступа
  const groupsMap = useMemo(() => {
    const map = {};
    groups.forEach((g) => {
      map[g.id] = g;
    });
    return map;
  }, [groups]);

  // Автоматический расчёт статистики и остатка абонементов по каждому ученику
  // Формула: Остаток = все оплаченные занятия − посещения (✓) − пропуски без справки (×)
  const studentStatsMap = useMemo(() => {
    const map = {};

    students.forEach((st) => {
      const stPayments = payments
        .filter((p) => p.studentId === st.id)
        .sort((a, b) => b.date.localeCompare(a.date));

      const totalPaid = stPayments.reduce(
        (sum, p) => sum + (Number(p.lessonsCount) || 0),
        0
      );
      const totalMoney = stPayments.reduce(
        (sum, p) => sum + (Number(p.amount) || 0),
        0
      );
      const lastPaymentDate = stPayments.length > 0 ? stPayments[0].date : null;

      let presentCount = 0;
      let absentUnexcusedCount = 0;
      let sickCount = 0;
      let cancelledCount = 0;

      lessons.forEach((les) => {
        const markKey = les.attendance?.[st.id];
        if (!markKey) return;
        if (markKey === 'present') presentCount += 1;
        else if (markKey === 'absent') absentUnexcusedCount += 1;
        else if (markKey === 'sick') sickCount += 1;
        else if (markKey === 'cancelled') cancelledCount += 1;
      });

      const usedCount = presentCount + absentUnexcusedCount;
      const savedCount = sickCount + cancelledCount;
      const balance = totalPaid - usedCount;

      map[st.id] = {
        totalPaid,
        totalMoney,
        lastPaymentDate,
        presentCount,
        absentUnexcusedCount,
        sickCount,
        cancelledCount,
        usedCount,
        savedCount,
        balance,
        payments: stPayments,
      };
    });

    return map;
  }, [students, payments, lessons]);

  // Обработчик выставления/изменения отметки посещаемости в ячейке
  const handleSetAttendanceMark = (lessonId, studentId, markKey) => {
    setLessons((prev) =>
      prev.map((les) => {
        if (les.id !== lessonId) return les;
        const nextAttendance = { ...(les.attendance || {}) };
        if (markKey === null) {
          delete nextAttendance[studentId];
        } else {
          nextAttendance[studentId] = markKey;
        }
        const updated = { ...les, attendance: nextAttendance };
        syncDoc('lessons', lessonId, updated);
        return updated;
      })
    );
  };

  // Сохранение занятия (создание или редактирование)
  const handleSaveLesson = (lessonData) => {
    if (lessonData.id) {
      setLessons((prev) =>
        prev.map((l) => {
          if (l.id !== lessonData.id) return l;
          const updated = { ...l, ...lessonData };
          syncDoc('lessons', updated.id, updated);
          return updated;
        })
      );
      showToast('Занятие обновлено');
    } else {
      const newLesson = {
        ...lessonData,
        id: generateId('les'),
        status: lessonData.status || 'active',
        cancelReason: lessonData.cancelReason || '',
        attendance: lessonData.attendance || {},
      };
      setLessons((prev) => [...prev, newLesson]);
      syncDoc('lessons', newLesson.id, newLesson);
      showToast('Новое занятие добавлено в журнал');
    }
    setLessonModalState({ open: false, lesson: null, defaultGroupId: '' });
  };

  // Отмена занятия преподавателем для всей группы + опциональный перенос на новую дату
  const handleConfirmCancelLesson = ({
    lessonId,
    reason,
    reschedule,
    newDate,
    newTopic,
  }) => {
    const targetLesson = lessons.find((l) => l.id === lessonId);
    if (!targetLesson) return;

    const groupStudents = students.filter(
      (s) => s.groupId === targetLesson.groupId
    );
    const cancelledAttendance = { ...(targetLesson.attendance || {}) };
    groupStudents.forEach((st) => {
      cancelledAttendance[st.id] = 'cancelled';
    });

    const cancelledLessonObj = {
      ...targetLesson,
      status: 'cancelled',
      cancelReason: reason,
      attendance: cancelledAttendance,
    };
    syncDoc('lessons', cancelledLessonObj.id, cancelledLessonObj);

    let rescheduledLessonObj = null;
    if (reschedule && newDate) {
      rescheduledLessonObj = {
        id: generateId('les'),
        date: newDate,
        groupId: targetLesson.groupId,
        topic: newTopic.trim() || targetLesson.topic,
        materials: targetLesson.materials || '',
        technique: targetLesson.technique || '',
        notes: `Перенос занятия от ${formatDateFull(targetLesson.date)}${
          reason ? ` (${reason})` : ''
        }`,
        status: 'active',
        cancelReason: '',
        attendance: {},
      };
      syncDoc('lessons', rescheduledLessonObj.id, rescheduledLessonObj);
    }

    setLessons((prev) => {
      const updated = prev.map((l) =>
        l.id === lessonId ? cancelledLessonObj : l
      );
      return rescheduledLessonObj ? [...updated, rescheduledLessonObj] : updated;
    });

    setCancelLessonModal({ open: false, lesson: null });
    showToast(
      reschedule && newDate
        ? `Занятие отменено (О) и перенесено на ${formatDateFull(newDate)}`
        : 'Занятие отменено преподавателем (О) — списаний нет'
    );
  };

  // Удаление занятия
  const handleDeleteLesson = (lesson) => {
    setConfirmDialog({
      open: true,
      title: 'Удалить занятие?',
      description: `Занятие «${lesson.topic}» от ${formatDateFull(
        lesson.date
      )} и все отметки за этот день будут удалены, а остатки абонементов пересчитаются.`,
      onConfirm: () => {
        setLessons((prev) => prev.filter((l) => l.id !== lesson.id));
        removeDoc('lessons', lesson.id);
        setConfirmDialog({ open: false, title: '', description: '', onConfirm: null });
        showToast('Занятие удалено');
      },
    });
  };

  // Сохранение ученика
  const handleSaveStudent = (studentData) => {
    if (studentData.id) {
      setStudents((prev) =>
        prev.map((s) => {
          if (s.id !== studentData.id) return s;
          const updated = { ...s, ...studentData };
          syncDoc('students', updated.id, updated);
          return updated;
        })
      );
      showToast('Данные ученика сохранены');
    } else {
      const newStudent = {
        ...studentData,
        id: generateId('st'),
      };
      setStudents((prev) => [...prev, newStudent]);
      syncDoc('students', newStudent.id, newStudent);
      if (!selectedHistoryStudentId) {
        setSelectedHistoryStudentId(newStudent.id);
      }
      showToast('Ученик добавлен в журнал');
    }
    setStudentModalState({ open: false, student: null });
  };

  // Удаление ученика
  const handleDeleteStudent = (student) => {
    setConfirmDialog({
      open: true,
      title: 'Удалить карточку ученика?',
      description: `Ученик ${student.lastName} ${student.firstName} будет удалён из списка.`,
      onConfirm: () => {
        setStudents((prev) => prev.filter((s) => s.id !== student.id));
        removeDoc('students', student.id);
        setConfirmDialog({ open: false, title: '', description: '', onConfirm: null });
        showToast('Ученик удалён');
      },
    });
  };

  // Добавление новой оплаты / абонемента
  const handleAddPayment = (paymentData) => {
    const newPayment = {
      ...paymentData,
      id: generateId('pay'),
    };
    setPayments((prev) => [newPayment, ...prev]);
    syncDoc('payments', newPayment.id, newPayment);
    setPaymentModalState({ open: false, defaultStudentId: '' });
    showToast(`Добавлен абонемент: +${paymentData.lessonsCount} зан.`);
  };

  // Удаление записи об оплате
  const handleDeletePayment = (payment) => {
    setConfirmDialog({
      open: true,
      title: 'Удалить запись об оплате?',
      description: `Оплата от ${formatDateFull(payment.date)} (+${
        payment.lessonsCount
      } зан., ${formatSum(
        payment.amount
      )}) будет удалена, остаток занятий пересчитается.`,
      onConfirm: () => {
        setPayments((prev) => prev.filter((p) => p.id !== payment.id));
        removeDoc('payments', payment.id);
        setConfirmDialog({ open: false, title: '', description: '', onConfirm: null });
        showToast('Запись об оплате удалена');
      },
    });
  };

  // Восстановление всей базы из резервной копии JSON
  const handleRestoreBackup = (data) => {
    if (data.studioName) {
      setStudioName(data.studioName);
      setStudioNameDraft(data.studioName);
      syncDoc('settings', 'studio', { name: data.studioName });
    }
    if (Array.isArray(data.groups)) {
      setGroups(data.groups);
      data.groups.forEach((g) => syncDoc('groups', g.id, g));
    }
    if (Array.isArray(data.students)) {
      setStudents(data.students);
      data.students.forEach((s) => syncDoc('students', s.id, s));
    }
    if (Array.isArray(data.lessons)) {
      setLessons(data.lessons);
      data.lessons.forEach((l) => syncDoc('lessons', l.id, l));
    }
    if (Array.isArray(data.payments)) {
      setPayments(data.payments);
      data.payments.forEach((p) => syncDoc('payments', p.id, p));
    }
    setBackupModalOpen(false);
    showToast('Данные успешно восстановлены из резервной копии');
  };

  // Открыть индивидуальную историю конкретного ученика
  const handleOpenStudentHistory = (studentId) => {
    setSelectedHistoryStudentId(studentId);
    setActiveTab('history');
  };

  // Сохранение названия студии
  const handleSaveStudioName = () => {
    const cleaned = studioNameDraft.trim();
    if (cleaned) {
      setStudioName(cleaned);
      syncDoc('settings', 'studio', { name: cleaned });
      showToast(`Название студии изменено на «${cleaned}»`);
    } else {
      setStudioNameDraft(studioName);
    }
    setIsEditingStudioName(false);
  };

  const navItems = [
    { id: 'attendance', label: 'Посещаемость', shortLabel: 'Журнал', icon: ClipboardCheck },
    { id: 'lessons', label: 'Занятия и темы', shortLabel: 'Темы', icon: BookOpen },
    { id: 'students', label: 'Ученики', shortLabel: 'Ученики', icon: Users },
    { id: 'payments', label: 'Оплаты', shortLabel: 'Оплаты', icon: CreditCard },
    { id: 'history', label: 'История ученика', shortLabel: 'Карточка', icon: History },
  ];

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 flex flex-col overflow-x-hidden pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-8">
      {/* Стили адаптации под iPhone 12 (safe-area, защита от автозума Safari при 16px, анимация шторок) */}
      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        @keyframes sheetSlideUp {
          from { transform: translateY(100%); opacity: 0.7; }
          to { transform: translateY(0); opacity: 1; }
        }
        .animate-sheet-up {
          animation: sheetSlideUp 0.22s cubic-bezier(0.22, 1, 0.36, 1);
        }
        @media (max-width: 639px) {
          input[type="text"],
          input[type="number"],
          input[type="date"],
          select,
          textarea {
            font-size: 16px !important;
          }
        }
      `}</style>

      {/* ВЕРХНЯЯ ШАПКА ПРИЛОЖЕНИЯ (С УЧЁТОМ ЧЁЛКИ IPHONE 12) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-stone-200 shadow-2xs pt-[env(safe-area-inset-top)]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
          {/* Логотип и редактируемое название студии */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500 flex items-center justify-center text-white shadow-sm shrink-0">
              <Palette className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              {isEditingStudioName ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    autoFocus
                    value={studioNameDraft}
                    onChange={(e) => setStudioNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveStudioName();
                      if (e.key === 'Escape') {
                        setStudioNameDraft(studioName);
                        setIsEditingStudioName(false);
                      }
                    }}
                    placeholder="Название"
                    className="px-2 py-1 text-base font-bold text-stone-900 bg-amber-50 border border-amber-400 rounded-xl focus:outline-none w-32 sm:w-52"
                  />
                  <button
                    type="button"
                    onClick={handleSaveStudioName}
                    className="w-9 h-9 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 flex items-center justify-center cursor-pointer shrink-0"
                    title="Сохранить название"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioNameDraft(studioName);
                      setIsEditingStudioName(false);
                    }}
                    className="w-9 h-9 rounded-xl bg-stone-100 text-stone-600 hover:bg-stone-200 flex items-center justify-center cursor-pointer shrink-0"
                    title="Отмена"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setStudioNameDraft(studioName);
                    setIsEditingStudioName(true);
                  }}
                  className="group flex items-center gap-1 text-left rounded-lg hover:bg-stone-100/80 px-1 py-0.5 -ml-1 transition-colors cursor-pointer max-w-full"
                  title="Нажмите, чтобы изменить название студии"
                >
                  <h1 className="text-[15px] sm:text-lg font-extrabold tracking-tight text-stone-900 truncate">
                    «{studioName}»
                  </h1>
                  <Edit3 className="w-3.5 h-3.5 text-stone-400 group-hover:text-amber-600 shrink-0 transition-colors" />
                </button>
              )}
              <p className="text-[10px] sm:text-xs text-stone-500 truncate leading-tight">
                Журнал преподавателя
              </p>
            </div>
          </div>

          {/* Навигация для больших экранов */}
          <nav className="hidden lg:flex items-center gap-1 bg-stone-100 p-1 rounded-2xl border border-stone-200/70">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs xl:text-sm font-semibold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900 hover:bg-white/50'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 ${
                      isActive ? 'text-amber-600' : 'text-stone-400'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Быстрые действия в шапке (зоны касания >= 40-44px для пальца на iPhone 12) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setBackupModalOpen(true)}
              className="w-10 h-10 rounded-xl bg-stone-100 hover:bg-stone-200 active:scale-95 text-stone-700 flex items-center justify-center transition-all cursor-pointer"
              title="Сохранение данных и резервная копия"
            >
              <Database className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setPaymentModalState({ open: true, defaultStudentId: '' })
              }
              className="h-10 px-2.5 sm:px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 active:scale-95 text-emerald-800 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1 transition-all cursor-pointer"
              title="Записать оплату абонемента"
            >
              <Wallet className="w-3.5 h-3.5 shrink-0" />
              <span>+ Оплата</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setLessonModalState({
                  open: true,
                  lesson: null,
                  defaultGroupId: groups[0]?.id || '',
                })
              }
              className="h-10 px-3 sm:px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-95 text-white text-xs sm:text-sm font-bold shadow-xs inline-flex items-center gap-1 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Занятие</span>
              <span className="sm:hidden">Урок</span>
            </button>
          </div>
        </div>
      </header>

      {/* ОСНОВНОЕ СОДЕРЖИМОЕ РАЗДЕЛОВ */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-2.5 sm:px-6 py-3 sm:py-6">
        {activeTab === 'attendance' && (
          <AttendanceJournalSection
            groups={groups}
            groupsMap={groupsMap}
            students={students}
            lessons={lessons}
            studentStatsMap={studentStatsMap}
            onSetMark={handleSetAttendanceMark}
            onAddLesson={(defaultGroupId) =>
              setLessonModalState({ open: true, lesson: null, defaultGroupId })
            }
            onEditLesson={(lesson) =>
              setLessonModalState({ open: true, lesson, defaultGroupId: '' })
            }
            onCancelLesson={(lesson) =>
              setCancelLessonModal({ open: true, lesson })
            }
            onOpenStudentHistory={handleOpenStudentHistory}
            onOpenPayment={(studentId) =>
              setPaymentModalState({ open: true, defaultStudentId: studentId })
            }
            onOpenGroups={() => setGroupModalOpen(true)}
            onAddStudent={() =>
              setStudentModalState({ open: true, student: null })
            }
          />
        )}

        {activeTab === 'lessons' && (
          <LessonsSection
            groups={groups}
            groupsMap={groupsMap}
            students={students}
            lessons={lessons}
            onAddLesson={(defaultGroupId) =>
              setLessonModalState({ open: true, lesson: null, defaultGroupId })
            }
            onEditLesson={(lesson) =>
              setLessonModalState({ open: true, lesson, defaultGroupId: '' })
            }
            onCancelLesson={(lesson) =>
              setCancelLessonModal({ open: true, lesson })
            }
            onDeleteLesson={handleDeleteLesson}
            onSetMark={handleSetAttendanceMark}
          />
        )}

        {activeTab === 'students' && (
          <StudentsSection
            groups={groups}
            groupsMap={groupsMap}
            students={students}
            studentStatsMap={studentStatsMap}
            onAddStudent={() =>
              setStudentModalState({ open: true, student: null })
            }
            onEditStudent={(student) =>
              setStudentModalState({ open: true, student })
            }
            onDeleteStudent={handleDeleteStudent}
            onOpenGroups={() => setGroupModalOpen(true)}
            onOpenPayment={(studentId) =>
              setPaymentModalState({ open: true, defaultStudentId: studentId })
            }
            onOpenHistory={handleOpenStudentHistory}
          />
        )}

        {activeTab === 'payments' && (
          <PaymentsSection
            payments={payments}
            students={students}
            groupsMap={groupsMap}
            studentStatsMap={studentStatsMap}
            onOpenPayment={(studentId = '') =>
              setPaymentModalState({ open: true, defaultStudentId: studentId })
            }
            onDeletePayment={handleDeletePayment}
            onOpenHistory={handleOpenStudentHistory}
          />
        )}

        {activeTab === 'history' && (
          <StudentHistorySection
            studioName={studioName}
            students={students}
            selectedStudentId={selectedHistoryStudentId}
            onSelectStudent={setSelectedHistoryStudentId}
            groupsMap={groupsMap}
            lessons={lessons}
            studentStatsMap={studentStatsMap}
            onOpenPayment={(studentId) =>
              setPaymentModalState({ open: true, defaultStudentId: studentId })
            }
            onNotify={showToast}
          />
        )}
      </main>

      {/* НИЖНИЙ ТАБ-БАР ДЛЯ IPHONE 12 (С УЧЁТОМ HOME INDICATOR SAFE-AREA) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-stone-200 px-1.5 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] shadow-lg">
        <div className="grid grid-cols-5 gap-1 max-w-md mx-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[46px] flex flex-col items-center justify-center py-1 px-0.5 rounded-xl active:scale-95 transition-all cursor-pointer ${
                  isActive
                    ? 'bg-amber-50 text-amber-700 font-bold'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                <Icon
                  className={`w-5 h-5 mb-0.5 ${
                    isActive ? 'text-amber-600' : 'text-stone-400'
                  }`}
                />
                <span className="text-[10px] leading-tight truncate max-w-full">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ВСПЛЫВАЮЩЕЕ УВЕДОМЛЕНИЕ (TOAST) */}
      {toastMessage && (
        <div className="fixed bottom-[calc(4.8rem+env(safe-area-inset-bottom))] lg:bottom-6 right-3 left-3 sm:left-auto z-50 bg-stone-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 text-xs sm:text-sm font-medium border border-stone-700">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* МОДАЛЬНОЕ ОКНО: СОЗДАНИЕ / РЕДАКТИРОВАНИЕ ЗАНЯТИЯ */}
      {lessonModalState.open && (
        <LessonFormModal
          groups={groups}
          initialLesson={lessonModalState.lesson}
          defaultGroupId={lessonModalState.defaultGroupId}
          onClose={() =>
            setLessonModalState({ open: false, lesson: null, defaultGroupId: '' })
          }
          onSave={handleSaveLesson}
        />
      )}

      {/* МОДАЛЬНОЕ ОКНО: ОТМЕНА ЗАНЯТИЯ ПРЕПОДАВАТЕЛЕМ И ПЕРЕНОС */}
      {cancelLessonModal.open && cancelLessonModal.lesson && (
        <CancelLessonModal
          lesson={cancelLessonModal.lesson}
          groupName={groupsMap[cancelLessonModal.lesson.groupId]?.name || ''}
          onClose={() => setCancelLessonModal({ open: false, lesson: null })}
          onConfirm={handleConfirmCancelLesson}
        />
      )}

      {/* МОДАЛЬНОЕ ОКНО: ДОБАВЛЕНИЕ / РЕДАКТИРОВАНИЕ УЧЕНИКА */}
      {studentModalState.open && (
        <StudentFormModal
          groups={groups}
          initialStudent={studentModalState.student}
          onClose={() => setStudentModalState({ open: false, student: null })}
          onSave={handleSaveStudent}
        />
      )}

      {/* МОДАЛЬНОЕ ОКНО: УПРАВЛЕНИЕ ГРУППАМИ */}
      {groupModalOpen && (
        <GroupsManageModal
          groups={groups}
          students={students}
          onClose={() => setGroupModalOpen(false)}
          onAddGroup={(name, schedule) => {
            const newGroup = { id: generateId('grp'), name, schedule };
            setGroups((prev) => [...prev, newGroup]);
            syncDoc('groups', newGroup.id, newGroup);
            showToast('Группа добавлена');
          }}
          onDeleteGroup={(groupId) => {
            const hasStudents = students.some((s) => s.groupId === groupId);
            if (hasStudents) {
              showToast('Сначала переведите учеников из этой группы');
              return;
            }
            setGroups((prev) => prev.filter((g) => g.id !== groupId));
            removeDoc('groups', groupId);
            showToast('Группа удалена');
          }}
        />
      )}

      {/* МОДАЛЬНОЕ ОКНО: ОФОРМЛЕНИЕ ОПЛАТЫ / АБОНЕМЕНТА */}
      {paymentModalState.open && (
        <PaymentFormModal
          students={students}
          groupsMap={groupsMap}
          defaultStudentId={paymentModalState.defaultStudentId}
          onClose={() =>
            setPaymentModalState({ open: false, defaultStudentId: '' })
          }
          onSave={handleAddPayment}
        />
      )}

      {/* МОДАЛЬНОЕ ОКНО: РЕЗЕРВНОЕ КОПИРОВАНИЕ И ХРАНЕНИЕ ДАННЫХ */}
      {backupModalOpen && (
        <BackupDataModal
          studioName={studioName}
          groups={groups}
          students={students}
          lessons={lessons}
          payments={payments}
          onClose={() => setBackupModalOpen(false)}
          onRestore={handleRestoreBackup}
          onNotify={showToast}
        />
      )}

      {/* МОДАЛЬНОЕ ОКНО ПОДТВЕРЖДЕНИЯ УДАЛЕНИЯ (BOTTOM SHEET НА IPHONE) */}
      {confirmDialog.open && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl border border-stone-200 space-y-4 animate-sheet-up">
            <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-stone-900">
                  {confirmDialog.title}
                </h3>
                <p className="text-xs sm:text-sm text-stone-600 mt-1">
                  {confirmDialog.description}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() =>
                  setConfirmDialog({
                    open: false,
                    title: '',
                    description: '',
                    onConfirm: null,
                  })
                }
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-semibold cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => confirmDialog.onConfirm && confirmDialog.onConfirm()}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer"
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 1. ГЛАВНЫЙ ЭКРАН — ТАБЛИЧНЫЙ ЖУРНАЛ ПОСЕЩАЕМОСТИ (АДАПТИРОВАН ПОД IPHONE 12)
// ============================================================================

function AttendanceJournalSection({
  groups,
  groupsMap,
  students,
  lessons,
  studentStatsMap,
  onSetMark,
  onAddLesson,
  onEditLesson,
  onCancelLesson,
  onOpenStudentHistory,
  onOpenPayment,
  onOpenGroups,
  onAddStudent,
}) {
  const [selectedGroupId, setSelectedGroupId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [activeCellPopover, setActiveCellPopover] = useState(null);

  const activeFiltersCount =
    (searchQuery.trim() ? 1 : 0) + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0);

  const filteredStudents = useMemo(() => {
    return students
      .filter((st) => {
        if (selectedGroupId !== 'all' && st.groupId !== selectedGroupId) {
          return false;
        }
        if (searchQuery.trim()) {
          const full = `${st.lastName} ${st.firstName}`.toLowerCase();
          if (!full.includes(searchQuery.trim().toLowerCase())) return false;
        }
        return true;
      })
      .sort((a, b) => a.lastName.localeCompare(b.lastName, 'ru'));
  }, [students, selectedGroupId, searchQuery]);

  const filteredLessons = useMemo(() => {
    return lessons
      .filter((les) => {
        if (selectedGroupId !== 'all' && les.groupId !== selectedGroupId) {
          return false;
        }
        if (dateFrom && les.date < dateFrom) return false;
        if (dateTo && les.date > dateTo) return false;
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [lessons, selectedGroupId, dateFrom, dateTo]);

  return (
    <div className="space-y-2.5 sm:space-y-4">
      {/* Компактная панель выбора группы и сворачиваемых фильтров для iPhone 12 */}
      <div className="bg-white rounded-2xl sm:rounded-3xl p-3 sm:p-5 border border-stone-200/80 shadow-2xs space-y-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedGroupId('all')}
            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
              selectedGroupId === 'all'
                ? 'bg-stone-900 text-white'
                : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
            }`}
          >
            Все ({students.length})
          </button>
          {groups.map((grp) => {
            const count = students.filter((s) => s.groupId === grp.id).length;
            const isSelected = selectedGroupId === grp.id;
            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => setSelectedGroupId(grp.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  isSelected
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                {grp.name} ({count})
              </button>
            );
          })}
        </div>

        {/* Кнопки управления на смартфоне: «+ Дата» и «Фильтры» */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onAddLesson(
                selectedGroupId !== 'all' ? selectedGroupId : groups[0]?.id || ''
              )
            }
            className="flex-1 sm:flex-initial min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 active:scale-98 text-amber-900 border border-amber-200 text-xs sm:text-sm font-bold transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Добавить дату занятия</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileFiltersOpen((v) => !v)}
            className={`sm:hidden min-h-[40px] px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
              mobileFiltersOpen || activeFiltersCount > 0
                ? 'bg-stone-900 text-white border-stone-900'
                : 'bg-stone-100 text-stone-700 border-stone-200'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Фильтры</span>
            {activeFiltersCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-amber-500 text-white text-[10px] font-black flex items-center justify-center">
                {activeFiltersCount}
              </span>
            )}
          </button>
        </div>

        {/* Поиск по ученику и фильтр по периоду (на iPhone раскрывается по кнопке «Фильтры») */}
        <div
          className={`${
            mobileFiltersOpen ? 'grid' : 'hidden'
          } sm:grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-stone-100`}
        >
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск ученика..."
              className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm focus:outline-none focus:border-amber-400"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-stone-500 w-6 shrink-0">
              С:
            </span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-stone-500 w-6 shrink-0">
              По:
            </span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
            />
            {activeFiltersCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                  setSearchQuery('');
                }}
                className="min-w-[42px] min-h-[42px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer shrink-0"
                title="Сбросить фильтры"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Компактная легенда обозначений посещаемости в одну строку на смартфоне */}
      <div className="bg-white rounded-2xl px-3 py-2 border border-stone-200/80 flex items-center justify-between sm:justify-start gap-2 sm:gap-5 overflow-x-auto no-scrollbar text-xs">
        {Object.values(MARKS_CONFIG).map((m) => (
          <div key={m.key} className="flex items-center gap-1.5 shrink-0">
            <span
              className={`w-6 h-6 rounded-lg border font-extrabold inline-flex items-center justify-center text-xs ${m.badgeBg}`}
            >
              {m.symbol}
            </span>
            <span className="font-semibold text-stone-800">{m.short}</span>
            <span className="text-stone-500 hidden md:inline">
              — {m.consequence}
            </span>
          </div>
        ))}
      </div>

      {/* КЛАССНЫЙ ЖУРНАЛ В ВИДЕ ТАБЛИЦЫ (ОПТИМИЗИРОВАН ПОД ШИРИНУ 390PX IPHONE 12) */}
      <div className="bg-white rounded-2xl sm:rounded-3xl border border-stone-200/90 shadow-2xs overflow-hidden">
        {students.length === 0 ? (
          <div className="p-6 sm:p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-3xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
              <Palette className="w-7 h-7" />
            </div>
            <div className="max-w-md mx-auto space-y-1.5">
              <h3 className="text-lg font-extrabold text-stone-900">
                Журнал готов к работе
              </h3>
              <p className="text-xs sm:text-sm text-stone-500">
                Создайте учебные группы, добавьте своих учеников и начинайте
                отмечать посещаемость и абонементы. Все изменения сохраняются
                автоматически.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onOpenGroups}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-bold cursor-pointer"
              >
                1. Создать группы
              </button>
              <button
                type="button"
                onClick={onAddStudent}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>2. Добавить ученика</span>
              </button>
            </div>
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-10 text-center text-stone-500 text-sm">
            Ученики по выбранным фильтрам не найдены.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-stone-100/90 border-b border-stone-200 text-xs font-bold text-stone-600">
                  <th className="sticky left-0 z-20 bg-stone-100 px-2.5 sm:px-3.5 py-2.5 w-[138px] min-w-[138px] max-w-[138px] sm:w-auto sm:min-w-[205px] sm:max-w-none border-r border-stone-200">
                    Ученик
                  </th>

                  {filteredLessons.map((les) => {
                    const isCancelled = les.status === 'cancelled';
                    return (
                      <th
                        key={les.id}
                        className={`px-1.5 py-2 text-center min-w-[66px] sm:min-w-[86px] border-r border-stone-200/80 align-top ${
                          isCancelled ? 'bg-slate-200/70' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onEditLesson(les)}
                          className="w-full flex flex-col items-center group cursor-pointer"
                          title={`${formatDateFull(les.date)} · ${
                            groupsMap[les.groupId]?.name || ''
                          }\nТема: ${les.topic}`}
                        >
                          <span
                            className={`text-xs sm:text-sm font-extrabold ${
                              isCancelled
                                ? 'text-slate-600 line-through'
                                : 'text-stone-900 group-hover:text-amber-700'
                            }`}
                          >
                            {formatDateShort(les.date)}
                          </span>
                          <span className="text-[10px] font-medium text-stone-500 line-clamp-1 max-w-[60px] sm:max-w-[78px] mt-0.5">
                            {isCancelled ? 'Отмена' : les.topic}
                          </span>
                        </button>
                        {!isCancelled && (
                          <button
                            type="button"
                            onClick={() => onCancelLesson(les)}
                            className="mt-0.5 text-[10px] text-stone-400 hover:text-rose-600 underline cursor-pointer"
                            title="Отменить занятие преподавателем (О)"
                          >
                            отмена
                          </button>
                        )}
                      </th>
                    );
                  })}

                  <th className="px-2.5 py-2.5 text-center min-w-[74px] bg-stone-100/90 border-r border-stone-200">
                    Опл.
                  </th>
                  <th className="px-2.5 py-2.5 text-center min-w-[78px] bg-stone-100/90 border-r border-stone-200">
                    Ост.
                  </th>
                  <th className="px-2.5 py-2.5 text-center min-w-[96px] bg-stone-100/90">
                    Посл. опл.
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-stone-200/80 text-sm">
                {filteredStudents.map((st) => {
                  const stats = studentStatsMap[st.id] || {
                    totalPaid: 0,
                    balance: 0,
                    lastPaymentDate: null,
                  };
                  const lowBalance = stats.balance <= 1;

                  return (
                    <tr
                      key={st.id}
                      className="hover:bg-amber-50/30 transition-colors"
                    >
                      {/* Компактная закреплённая колонка для iPhone 12: ФИО + мгновенный бейдж остатка */}
                      <td className="sticky left-0 z-10 bg-white px-2.5 sm:px-3.5 py-2 w-[138px] min-w-[138px] max-w-[138px] sm:w-auto sm:min-w-[205px] sm:max-w-none border-r border-stone-200">
                        <div className="flex flex-col gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenStudentHistory(st.id)}
                            className="text-left group cursor-pointer block w-full"
                          >
                            <div className="text-[13px] sm:text-sm font-bold text-stone-900 group-hover:text-amber-700 leading-tight truncate">
                              {st.lastName}
                            </div>
                            <div className="text-xs text-stone-600 leading-tight truncate">
                              {st.firstName}
                            </div>
                          </button>

                          <div className="flex items-center gap-1 flex-wrap">
                            <button
                              type="button"
                              onClick={() => onOpenPayment(st.id)}
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold border cursor-pointer ${
                                lowBalance
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                              title="Остаток занятий (нажмите для пополнения)"
                            >
                              ост: {stats.balance}
                            </button>
                            {selectedGroupId === 'all' &&
                              groupsMap[st.groupId]?.name && (
                                <span className="text-[10px] text-stone-400 truncate max-w-[70px] sm:max-w-[115px]">
                                  {groupsMap[st.groupId].name}
                                </span>
                              )}
                          </div>
                        </div>
                      </td>

                      {filteredLessons.map((les) => {
                        const isForeignGroup = les.groupId !== st.groupId;
                        const markKey = les.attendance?.[st.id] || null;
                        const markCfg = markKey ? MARKS_CONFIG[markKey] : null;

                        if (isForeignGroup) {
                          return (
                            <td
                              key={les.id}
                              className="px-1 py-1.5 text-center border-r border-stone-100 bg-stone-50/60 text-stone-300 select-none"
                            >
                              ·
                            </td>
                          );
                        }

                        return (
                          <td
                            key={les.id}
                            className="px-1 py-1.5 text-center border-r border-stone-100"
                          >
                            {/* Кнопка отметки 44x44px — стандарт iOS для комфортного нажатия пальцем */}
                            <button
                              type="button"
                              onClick={() =>
                                setActiveCellPopover({
                                  lessonId: les.id,
                                  studentId: st.id,
                                  studentName: `${st.lastName} ${st.firstName}`,
                                  date: les.date,
                                  topic: les.topic,
                                  currentMark: markKey,
                                })
                              }
                              className={`w-11 h-11 rounded-xl border text-base font-extrabold inline-flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
                                markCfg
                                  ? markCfg.cellBg
                                  : 'bg-stone-50 hover:bg-amber-50 text-stone-300 hover:text-amber-600 border-dashed border-stone-200'
                              }`}
                              title={
                                markCfg
                                  ? `${markCfg.label} (${markCfg.consequence})`
                                  : 'Нажмите, чтобы поставить отметку'
                              }
                            >
                              {markCfg ? markCfg.symbol : '+'}
                            </button>
                          </td>
                        );
                      })}

                      <td className="px-2.5 py-2 text-center font-bold text-stone-700 border-r border-stone-100 text-xs sm:text-sm">
                        {stats.totalPaid}
                      </td>

                      <td className="px-2.5 py-2 text-center border-r border-stone-100">
                        <button
                          type="button"
                          onClick={() => onOpenPayment(st.id)}
                          className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs sm:text-sm font-extrabold border cursor-pointer ${
                            lowBalance
                              ? 'bg-rose-100 text-rose-800 border-rose-300'
                              : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          }`}
                          title="Нажмите, чтобы пополнить абонемент"
                        >
                          {stats.balance}
                        </button>
                      </td>

                      <td className="px-2.5 py-2 text-center text-xs font-medium text-stone-500">
                        {formatDateFull(stats.lastPaymentDate)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* НИЖНЯЯ ШТОРКА (BOTTOM SHEET) ВЫБОРА ОТМЕТКИ ПОСЕЩАЕМОСТИ ДЛЯ IPHONE 12 */}
      {activeCellPopover && (
        <div
          className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveCellPopover(null)}
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-3xl max-w-sm w-full p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl border border-stone-200 space-y-3.5 animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-stone-100">
              <div className="min-w-0">
                <div className="text-xs font-bold text-amber-700 truncate">
                  {formatDateFull(activeCellPopover.date)} · {activeCellPopover.topic}
                </div>
                <h3 className="text-base font-extrabold text-stone-900 mt-0.5 truncate">
                  {activeCellPopover.studentName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveCellPopover(null)}
                className="w-9 h-9 rounded-xl hover:bg-stone-100 text-stone-500 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {Object.values(MARKS_CONFIG).map((m) => {
                const isSelected = activeCellPopover.currentMark === m.key;
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => {
                      onSetMark(
                        activeCellPopover.lessonId,
                        activeCellPopover.studentId,
                        m.key
                      );
                      setActiveCellPopover(null);
                    }}
                    className={`min-h-[52px] flex items-center justify-between p-3 rounded-2xl border text-left active:scale-99 transition-all cursor-pointer ${
                      isSelected
                        ? 'ring-2 ring-amber-500 border-amber-400 bg-amber-50/40'
                        : 'border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`w-10 h-10 rounded-xl border text-base font-extrabold flex items-center justify-center shrink-0 ${m.badgeBg}`}
                      >
                        {m.symbol}
                      </span>
                      <div>
                        <div className="text-sm font-bold text-stone-900">
                          {m.label}
                        </div>
                        <div className="text-xs text-stone-500">
                          {m.consequence}
                        </div>
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-5 h-5 text-amber-600 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {activeCellPopover.currentMark && (
              <button
                type="button"
                onClick={() => {
                  onSetMark(
                    activeCellPopover.lessonId,
                    activeCellPopover.studentId,
                    null
                  );
                  setActiveCellPopover(null);
                }}
                className="w-full min-h-[44px] py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 text-xs font-bold cursor-pointer"
              >
                Очистить отметку
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. РАЗДЕЛ «ЗАНЯТИЯ И ТЕМЫ»
// ============================================================================

function LessonsSection({
  groups,
  groupsMap,
  students,
  lessons,
  onAddLesson,
  onEditLesson,
  onCancelLesson,
  onDeleteLesson,
  onSetMark,
}) {
  const [groupFilter, setGroupFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [expandedLessonId, setExpandedLessonId] = useState(null);

  const filteredLessons = useMemo(() => {
    return lessons
      .filter((les) => {
        if (groupFilter !== 'all' && les.groupId !== groupFilter) return false;
        if (statusFilter !== 'all' && les.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [lessons, groupFilter, statusFilter]);

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 border border-stone-200/80 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="min-h-[42px] px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm font-bold text-stone-800"
          >
            <option value="all">Все группы</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[42px] px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm font-bold text-stone-800"
          >
            <option value="all">Все статусы</option>
            <option value="active">Активные</option>
            <option value="cancelled">Отменённые</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() =>
            onAddLesson(groupFilter !== 'all' ? groupFilter : groups[0]?.id || '')
          }
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Новое занятие и тема</span>
        </button>
      </div>

      {filteredLessons.length === 0 ? (
        <div className="bg-white rounded-2xl sm:rounded-3xl p-10 text-center border border-stone-200 text-stone-500 text-sm">
          Занятий по выбранным фильтрам пока нет.
        </div>
      ) : (
        <div className="space-y-2.5 sm:space-y-3">
          {filteredLessons.map((les) => {
            const isCancelled = les.status === 'cancelled';
            const grp = groupsMap[les.groupId];
            const groupStudents = students
              .filter((s) => s.groupId === les.groupId)
              .sort((a, b) => a.lastName.localeCompare(b.lastName, 'ru'));
            const isExpanded = expandedLessonId === les.id;

            const presentCount = groupStudents.filter(
              (s) => les.attendance?.[s.id] === 'present'
            ).length;

            return (
              <div
                key={les.id}
                className={`bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 border transition-all ${
                  isCancelled
                    ? 'border-slate-300 bg-slate-50/70'
                    : 'border-stone-200/90 shadow-2xs'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-100 text-amber-900 text-xs font-extrabold">
                        <Calendar className="w-3.5 h-3.5" />
                        {formatDateFull(les.date)}
                      </span>
                      <span className="px-2.5 py-1 rounded-xl bg-stone-100 text-stone-700 text-xs font-bold">
                        {grp ? grp.name : 'Группа не указана'}
                      </span>
                      {isCancelled ? (
                        <span className="px-2.5 py-1 rounded-xl bg-slate-200 text-slate-800 text-xs font-extrabold">
                          Отменено (О)
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold">
                          Было: {presentCount}/{groupStudents.length}
                        </span>
                      )}
                    </div>

                    <h3 className="text-base sm:text-lg font-extrabold text-stone-900">
                      {les.topic}
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-stone-600 pt-0.5">
                      {les.materials && (
                        <div>
                          <span className="font-bold text-stone-700">
                            Материалы:
                          </span>{' '}
                          {les.materials}
                        </div>
                      )}
                      {les.technique && (
                        <div>
                          <span className="font-bold text-stone-700">
                            Техника:
                          </span>{' '}
                          {les.technique}
                        </div>
                      )}
                      {les.cancelReason && (
                        <div className="text-rose-700 font-semibold sm:col-span-2">
                          Причина отмены: {les.cancelReason}
                        </div>
                      )}
                      {les.notes && (
                        <div className="text-stone-500 italic sm:col-span-2">
                          Заметка: {les.notes}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0 pt-1 md:pt-0">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedLessonId(isExpanded ? null : les.id)
                      }
                      className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold cursor-pointer"
                    >
                      <span>Список ({groupStudents.length})</span>
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {!isCancelled && (
                      <button
                        type="button"
                        onClick={() => onCancelLesson(les)}
                        className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                        title="Отменить занятие для всей группы и перенести"
                      >
                        <CalendarOff className="w-3.5 h-3.5" />
                        <span>Отмена (О)</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onEditLesson(les)}
                      className="w-9 h-9 rounded-xl hover:bg-amber-50 text-stone-500 hover:text-amber-700 flex items-center justify-center cursor-pointer"
                      title="Редактировать тему и детали"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteLesson(les)}
                      className="w-9 h-9 rounded-xl hover:bg-rose-50 text-stone-400 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                      title="Удалить занятие"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-3.5 pt-3 border-t border-stone-200/80 space-y-2">
                    <div className="text-xs font-bold text-stone-500 uppercase tracking-wider">
                      Посещаемость на {formatDateFull(les.date)}:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {groupStudents.map((st) => {
                        const currentMark = les.attendance?.[st.id] || null;
                        return (
                          <div
                            key={st.id}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-stone-50 border border-stone-200/70"
                          >
                            <span className="text-xs sm:text-sm font-bold text-stone-800 truncate">
                              {st.lastName} {st.firstName}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {Object.values(MARKS_CONFIG).map((m) => (
                                <button
                                  key={m.key}
                                  type="button"
                                  onClick={() =>
                                    onSetMark(
                                      les.id,
                                      st.id,
                                      currentMark === m.key ? null : m.key
                                    )
                                  }
                                  className={`w-9 h-9 rounded-xl border text-xs font-extrabold cursor-pointer transition-all ${
                                    currentMark === m.key
                                      ? `${m.badgeBg} ring-2 ring-amber-400`
                                      : 'bg-white text-stone-400 border-stone-200 hover:text-stone-700'
                                  }`}
                                  title={m.label}
                                >
                                  {m.symbol}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 3. РАЗДЕЛ «УЧЕНИКИ И ГРУППЫ»
// ============================================================================

function StudentsSection({
  groups,
  groupsMap,
  students,
  studentStatsMap,
  onAddStudent,
  onEditStudent,
  onDeleteStudent,
  onOpenGroups,
  onOpenPayment,
  onOpenHistory,
}) {
  const [groupFilter, setGroupFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [onlyLowBalance, setOnlyLowBalance] = useState(false);

  const filteredStudents = useMemo(() => {
    return students
      .filter((st) => {
        if (groupFilter !== 'all' && st.groupId !== groupFilter) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const full = `${st.lastName} ${st.firstName} ${st.parentContact || ''}`.toLowerCase();
          if (!full.includes(q)) return false;
        }
        if (onlyLowBalance) {
          const bal = studentStatsMap[st.id]?.balance ?? 0;
          if (bal > 2) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const balA = studentStatsMap[a.id]?.balance ?? 0;
        const balB = studentStatsMap[b.id]?.balance ?? 0;
        if (balA !== balB) return balA - balB;
        return a.lastName.localeCompare(b.lastName, 'ru');
      });
  }, [students, groupFilter, search, onlyLowBalance, studentStatsMap]);

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 border border-stone-200/80 shadow-2xs space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm font-bold text-stone-800"
            >
              <option value="all">Все ({students.length})</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>

            <label className="min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-50/70 border border-rose-200 text-xs font-bold text-rose-800 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyLowBalance}
                onChange={(e) => setOnlyLowBalance(e.target.checked)}
                className="accent-rose-600 w-4 h-4"
              />
              <span>Ост. ≤ 2</span>
            </label>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenGroups}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs sm:text-sm font-bold cursor-pointer"
            >
              Группы ({groups.length})
            </button>
            <button
              type="button"
              onClick={onAddStudent}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Ученик</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по фамилии, имени или телефону..."
            className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {filteredStudents.map((st) => {
          const grp = groupsMap[st.groupId];
          const stats = studentStatsMap[st.id] || {
            totalPaid: 0,
            usedCount: 0,
            balance: 0,
            lastPaymentDate: null,
          };
          const isLow = stats.balance <= 1;

          return (
            <div
              key={st.id}
              className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-5 border border-stone-200/90 shadow-2xs flex flex-col justify-between gap-3.5"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base sm:text-lg font-extrabold text-stone-900">
                      {st.lastName} {st.firstName}
                    </h3>
                    <div className="text-xs font-semibold text-amber-700">
                      {grp ? grp.name : 'Без группы'}
                    </div>
                  </div>
                  <div
                    className={`px-3 py-1 rounded-2xl border text-center shrink-0 ${
                      isLow
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    <div className="text-[10px] font-bold uppercase">
                      Остаток
                    </div>
                    <div className="text-lg font-black leading-tight">
                      {stats.balance}
                    </div>
                  </div>
                </div>

                {st.parentContact && (
                  <div className="flex items-center gap-1.5 text-xs text-stone-600">
                    <Phone className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                    <span className="truncate">{st.parentContact}</span>
                  </div>
                )}

                {st.note && (
                  <p className="text-xs text-stone-500 bg-stone-50 p-2.5 rounded-xl border border-stone-100">
                    {st.note}
                  </p>
                )}

                <div className="grid grid-cols-3 gap-2 pt-1 text-center text-xs">
                  <div className="p-2 rounded-xl bg-stone-50">
                    <div className="text-stone-400 text-[10px]">Оплачено</div>
                    <div className="font-extrabold text-stone-800">
                      {stats.totalPaid}
                    </div>
                  </div>
                  <div className="p-2 rounded-xl bg-stone-50">
                    <div className="text-stone-400 text-[10px]">Списано</div>
                    <div className="font-extrabold text-stone-800">
                      {stats.usedCount}
                    </div>
                  </div>
                  <div className="p-2 rounded-xl bg-stone-50">
                    <div className="text-stone-400 text-[10px]">Оплата</div>
                    <div className="font-bold text-stone-700">
                      {formatDateShort(stats.lastPaymentDate)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => onOpenPayment(st.id)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer"
                >
                  + Оплата
                </button>
                <button
                  type="button"
                  onClick={() => onOpenHistory(st.id)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold cursor-pointer"
                >
                  Карточка
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onEditStudent(st)}
                    className="w-9 h-9 rounded-xl hover:bg-stone-100 text-stone-500 flex items-center justify-center cursor-pointer"
                    title="Редактировать"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteStudent(st)}
                    className="w-9 h-9 rounded-xl hover:bg-rose-50 text-stone-400 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                    title="Удалить"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// 4. РАЗДЕЛ «ОПЛАТЫ И АБОНЕМЕНТЫ» (КАРТОЧКИ НА IPHONE 12 + ТАБЛИЦА НА ПК)
// ============================================================================

function PaymentsSection({
  payments,
  students,
  groupsMap,
  studentStatsMap,
  onOpenPayment,
  onDeletePayment,
  onOpenHistory,
}) {
  const [studentFilter, setStudentFilter] = useState('all');

  const studentsMap = useMemo(() => {
    const map = {};
    students.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [students]);

  const sortedStudents = useMemo(
    () =>
      [...students].sort((a, b) => a.lastName.localeCompare(b.lastName, 'ru')),
    [students]
  );

  const filteredPayments = useMemo(() => {
    return payments
      .filter((p) => {
        if (studentFilter !== 'all' && p.studentId !== studentFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [payments, studentFilter]);

  const totalAmount = useMemo(
    () =>
      filteredPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0),
    [filteredPayments]
  );

  const totalLessons = useMemo(
    () =>
      filteredPayments.reduce(
        (sum, p) => sum + (Number(p.lessonsCount) || 0),
        0
      ),
    [filteredPayments]
  );

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
        <div className="col-span-2 sm:col-span-1 bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-5 border border-stone-200/80 shadow-2xs">
          <div className="text-[11px] font-bold text-stone-400 uppercase">
            Сумма по выборке
          </div>
          <div className="text-xl sm:text-2xl font-black text-emerald-700 mt-0.5">
            {formatSum(totalAmount)}
          </div>
          <div className="text-xs text-stone-500 mt-0.5">
            Платежей: {filteredPayments.length}
          </div>
        </div>

        <div className="bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 border border-stone-200/80 shadow-2xs">
          <div className="text-[11px] font-bold text-stone-400 uppercase">
            Занятий
          </div>
          <div className="text-lg sm:text-2xl font-black text-stone-900 mt-0.5">
            {totalLessons} зан.
          </div>
          <div className="text-[11px] text-stone-500 mt-0.5">
            Без срока
          </div>
        </div>

        <div className="bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 border border-stone-200/80 shadow-2xs flex flex-col justify-between">
          <div className="text-[11px] font-bold text-stone-400 uppercase">
            Абонемент
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenPayment(studentFilter !== 'all' ? studentFilter : '')
            }
            className="mt-1.5 w-full min-h-[40px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Оплата</span>
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-4 border border-stone-200/80 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-stone-400" />
          <span className="text-xs font-bold text-stone-600">
            Фильтр по ученику:
          </span>
        </div>
        <select
          value={studentFilter}
          onChange={(e) => setStudentFilter(e.target.value)}
          className="min-h-[42px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm font-bold text-stone-800 sm:min-w-[260px]"
        >
          <option value="all">Все ученики</option>
          {sortedStudents.map((s) => (
            <option key={s.id} value={s.id}>
              {s.lastName} {s.firstName} (ост:{' '}
              {studentStatsMap[s.id]?.balance ?? 0})
            </option>
          ))}
        </select>
      </div>

      {filteredPayments.length === 0 ? (
        <div className="bg-white rounded-2xl sm:rounded-3xl border border-stone-200/90 p-10 text-center text-stone-500 text-sm">
          Записей об оплате пока нет.
        </div>
      ) : (
        <>
          {/* Мобильные карточки платежей для iPhone 12 (без горизонтального скролла) */}
          <div className="md:hidden space-y-2.5">
            {filteredPayments.map((p) => {
              const st = studentsMap[p.studentId];
              return (
                <div
                  key={p.id}
                  className="bg-white rounded-2xl p-3.5 border border-stone-200/90 shadow-2xs space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {st ? (
                        <button
                          type="button"
                          onClick={() => onOpenHistory(st.id)}
                          className="font-extrabold text-sm text-stone-900 hover:text-amber-700 text-left cursor-pointer truncate block"
                        >
                          {st.lastName} {st.firstName}
                        </button>
                      ) : (
                        <span className="text-xs text-stone-400">
                          Ученик удалён
                        </span>
                      )}
                      <div className="text-[11px] text-stone-500 mt-0.5">
                        {formatDateFull(p.date)}
                        {st && groupsMap[st.groupId]?.name
                          ? ` · ${groupsMap[st.groupId].name}`
                          : ''}
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-800 font-extrabold text-xs shrink-0">
                      +{p.lessonsCount} зан.
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-stone-100">
                    <div className="min-w-0">
                      <div className="text-sm font-black text-stone-900">
                        {formatSum(p.amount)}
                      </div>
                      {p.comment && (
                        <div className="text-xs text-stone-500 truncate">
                          {p.comment}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeletePayment(p)}
                      className="w-9 h-9 rounded-xl hover:bg-rose-50 text-stone-400 hover:text-rose-600 flex items-center justify-center cursor-pointer shrink-0"
                      title="Удалить запись об оплате"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Таблица для планшетов и компьютеров */}
          <div className="hidden md:block bg-white rounded-3xl border border-stone-200/90 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-stone-100/90 border-b border-stone-200 text-xs font-bold text-stone-600">
                    <th className="px-4 py-3">Дата оплаты</th>
                    <th className="px-4 py-3">Ученик</th>
                    <th className="px-4 py-3">Занятий</th>
                    <th className="px-4 py-3">Сумма</th>
                    <th className="px-4 py-3">Комментарий</th>
                    <th className="px-4 py-3 text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {filteredPayments.map((p) => {
                    const st = studentsMap[p.studentId];
                    return (
                      <tr key={p.id} className="hover:bg-stone-50/80">
                        <td className="px-4 py-3 font-semibold text-stone-700 whitespace-nowrap">
                          {formatDateFull(p.date)}
                        </td>
                        <td className="px-4 py-3">
                          {st ? (
                            <button
                              type="button"
                              onClick={() => onOpenHistory(st.id)}
                              className="font-bold text-stone-900 hover:text-amber-700 text-left cursor-pointer"
                            >
                              {st.lastName} {st.firstName}
                              <span className="block text-[11px] font-normal text-stone-400">
                                {groupsMap[st.groupId]?.name || ''}
                              </span>
                            </button>
                          ) : (
                            <span className="text-stone-400">Ученик удалён</span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-800 font-extrabold text-xs">
                            +{p.lessonsCount} зан.
                          </span>
                        </td>
                        <td className="px-4 py-3 font-extrabold text-stone-900 whitespace-nowrap">
                          {formatSum(p.amount)}
                        </td>
                        <td className="px-4 py-3 text-stone-600">
                          {p.comment || '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onDeletePayment(p)}
                            className="p-2 rounded-xl hover:bg-rose-50 text-stone-400 hover:text-rose-600 cursor-pointer"
                            title="Удалить запись об оплате"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ============================================================================
// ГЕНЕРАЦИЯ ОТЧЁТА ОБ ОПЛАТЕ И ПОСЕЩАЕМОСТИ В ФОРМАТЕ JPG
// ============================================================================

function drawRoundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapCanvasText(ctx, text, maxWidth) {
  const safeText = String(text || '');
  if (!safeText) return [''];
  const words = safeText.split(/\s+/);
  const lines = [];
  let currentLine = '';

  words.forEach((word) => {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(testLine).width <= maxWidth) {
      currentLine = testLine;
    } else {
      if (currentLine) lines.push(currentLine);
      currentLine = word;
    }
  });

  if (currentLine) lines.push(currentLine);
  return lines.length > 0 ? lines : [''];
}

function generateStudentReportJpg({
  studioName,
  student,
  group,
  stats,
  chronology,
}) {
  const W = 900;
  const PAD = 44;
  const INNER_W = W - PAD * 2;
  const FONT =
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');

  mCtx.font = `600 15px ${FONT}`;
  const lessonRows = chronology.map((item) => {
    const topicLines = wrapCanvasText(mCtx, item.topic, 430);
    const rowH = Math.max(46, topicLines.length * 21 + 22);
    return { item, topicLines, rowH };
  });

  mCtx.font = `400 14px ${FONT}`;
  const paymentRows = stats.payments.map((p) => {
    const commentLines = wrapCanvasText(mCtx, p.comment || '—', 330);
    const rowH = Math.max(42, commentLines.length * 20 + 20);
    return { p, commentLines, rowH };
  });

  const headerH = 148;
  const studentCardH = 112;
  const statsGridH = 112;
  const paymentsHeaderH = 44;
  const paymentsTableH =
    paymentRows.length > 0
      ? 38 + paymentRows.reduce((acc, r) => acc + r.rowH, 0)
      : 54;
  const lessonsHeaderH = 44;
  const lessonsTableH =
    lessonRows.length > 0
      ? 38 + lessonRows.reduce((acc, r) => acc + r.rowH, 0)
      : 54;
  const footerH = 76;

  const totalH =
    headerH +
    24 +
    studentCardH +
    20 +
    statsGridH +
    28 +
    paymentsHeaderH +
    paymentsTableH +
    28 +
    lessonsHeaderH +
    lessonsTableH +
    24 +
    footerH;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = totalH * scale;

  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, totalH);

  const headerGrad = ctx.createLinearGradient(0, 0, W, headerH);
  headerGrad.addColorStop(0, '#d97706');
  headerGrad.addColorStop(0.55, '#ea580c');
  headerGrad.addColorStop(1, '#e11d48');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(0, 0, W, headerH);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.arc(W - 70, 30, 95, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(W - 180, 130, 65, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText(`Студия «${studioName}»`, PAD, 58);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.font = `600 17px ${FONT}`;
  ctx.fillText('Отчёт об оплате абонемента и посещаемости', PAD, 90);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.font = `500 14px ${FONT}`;
  ctx.fillText(`Дата формирования: ${formatDateFull(getTodayISO())}`, PAD, 118);

  let y = headerH + 24;

  drawRoundRect(ctx, PAD, y, INNER_W, studentCardH, 20);
  ctx.fillStyle = '#fafaf9';
  ctx.fill();
  ctx.strokeStyle = '#e7e5e4';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#78716c';
  ctx.font = `700 12px ${FONT}`;
  ctx.fillText('УЧЕНИК', PAD + 22, y + 30);

  ctx.fillStyle = '#1c1917';
  ctx.font = `800 26px ${FONT}`;
  ctx.fillText(`${student.lastName} ${student.firstName}`, PAD + 22, y + 62);

  ctx.fillStyle = '#57534e';
  ctx.font = `600 15px ${FONT}`;
  ctx.fillText(
    group
      ? `${group.name}${group.schedule ? ` · ${group.schedule}` : ''}`
      : 'Группа не указана',
    PAD + 22,
    y + 88
  );

  const badgeW = 195;
  const badgeH = 82;
  const badgeX = PAD + INNER_W - badgeW - 16;
  const badgeY = y + 15;
  const isZeroOrLess = stats.balance <= 0;

  drawRoundRect(ctx, badgeX, badgeY, badgeW, badgeH, 16);
  ctx.fillStyle = isZeroOrLess ? '#ffe4e6' : '#d1fae5';
  ctx.fill();
  ctx.strokeStyle = isZeroOrLess ? '#fda4af' : '#6ee7b7';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = isZeroOrLess ? '#9f1239' : '#065f46';
  ctx.font = `700 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('ОСТАТОК ЗАНЯТИЙ', badgeX + badgeW / 2, badgeY + 24);

  ctx.font = `900 34px ${FONT}`;
  ctx.fillText(String(stats.balance), badgeX + badgeW / 2, badgeY + 60);

  ctx.font = `500 11px ${FONT}`;
  ctx.fillText('Бессрочный абонемент', badgeX + badgeW / 2, badgeY + 75);
  ctx.textAlign = 'left';

  y += studentCardH + 20;

  const gap = 14;
  const boxW = (INNER_W - gap * 3) / 4;
  const summaryCards = [
    {
      title: 'Оплачено всего',
      value: `${stats.totalPaid} зан.`,
      sub: formatSum(stats.totalMoney),
      valueColor: '#1c1917',
      subColor: '#047857',
    },
    {
      title: 'Использовано',
      value: `${stats.usedCount} зан.`,
      sub: `✓ Был: ${stats.presentCount} · × Пропуск: ${stats.absentUnexcusedCount}`,
      valueColor: '#1c1917',
      subColor: '#57534e',
    },
    {
      title: 'Сохранено',
      value: `${stats.savedCount} зан.`,
      sub: `Б Болезнь: ${stats.sickCount} · О Отмена: ${stats.cancelledCount}`,
      valueColor: '#92400e',
      subColor: '#57534e',
    },
    {
      title: 'Последняя оплата',
      value: stats.lastPaymentDate ? formatDateFull(stats.lastPaymentDate) : '—',
      sub: `Платежей: ${stats.payments.length}`,
      valueColor: '#1c1917',
      subColor: '#57534e',
    },
  ];

  summaryCards.forEach((card, idx) => {
    const bx = PAD + idx * (boxW + gap);
    drawRoundRect(ctx, bx, y, boxW, statsGridH, 16);
    ctx.fillStyle = '#fafaf9';
    ctx.fill();
    ctx.strokeStyle = '#e7e5e4';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#78716c';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(card.title, bx + 16, y + 28);

    ctx.fillStyle = card.valueColor;
    ctx.font = `800 22px ${FONT}`;
    ctx.fillText(card.value, bx + 16, y + 60);

    ctx.fillStyle = card.subColor;
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText(card.sub, bx + 16, y + 86);
  });

  y += statsGridH + 28;

  ctx.fillStyle = '#1c1917';
  ctx.font = `800 19px ${FONT}`;
  ctx.fillText('История оплат и абонементов', PAD, y + 26);
  y += paymentsHeaderH;

  drawRoundRect(ctx, PAD, y, INNER_W, paymentsTableH, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#d6d3d1';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  if (paymentRows.length === 0) {
    ctx.fillStyle = '#78716c';
    ctx.font = `500 14px ${FONT}`;
    ctx.fillText('Оплат пока не зарегистрировано', PAD + 18, y + 32);
    y += paymentsTableH;
  } else {
    ctx.fillStyle = '#f5f5f4';
    ctx.fillRect(PAD + 1, y + 1, INNER_W - 2, 36);
    ctx.strokeStyle = '#e7e5e4';
    ctx.beginPath();
    ctx.moveTo(PAD, y + 37);
    ctx.lineTo(PAD + INNER_W, y + 37);
    ctx.stroke();

    ctx.fillStyle = '#57534e';
    ctx.font = `700 13px ${FONT}`;
    ctx.fillText('Дата', PAD + 18, y + 24);
    ctx.fillText('Занятий', PAD + 150, y + 24);
    ctx.fillText('Сумма', PAD + 275, y + 24);
    ctx.fillText('Комментарий', PAD + 440, y + 24);

    let py = y + 38;
    paymentRows.forEach((row, idx) => {
      if (idx > 0) {
        ctx.strokeStyle = '#f5f5f4';
        ctx.beginPath();
        ctx.moveTo(PAD, py);
        ctx.lineTo(PAD + INNER_W, py);
        ctx.stroke();
      }
      ctx.fillStyle = '#292524';
      ctx.font = `600 14px ${FONT}`;
      ctx.fillText(formatDateFull(row.p.date), PAD + 18, py + 26);

      ctx.fillStyle = '#047857';
      ctx.font = `800 14px ${FONT}`;
      ctx.fillText(`+${row.p.lessonsCount} зан.`, PAD + 150, py + 26);

      ctx.fillStyle = '#1c1917';
      ctx.font = `700 14px ${FONT}`;
      ctx.fillText(formatSum(row.p.amount), PAD + 275, py + 26);

      ctx.fillStyle = '#57534e';
      ctx.font = `400 14px ${FONT}`;
      row.commentLines.forEach((line, lIdx) => {
        ctx.fillText(line, PAD + 440, py + 26 + lIdx * 20);
      });

      py += row.rowH;
    });
    y += paymentsTableH;
  }

  y += 28;

  ctx.fillStyle = '#1c1917';
  ctx.font = `800 19px ${FONT}`;
  ctx.fillText(
    `Посещаемость и темы занятий (${lessonRows.length})`,
    PAD,
    y + 26
  );
  y += lessonsHeaderH;

  drawRoundRect(ctx, PAD, y, INNER_W, lessonsTableH, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#d6d3d1';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  if (lessonRows.length === 0) {
    ctx.fillStyle = '#78716c';
    ctx.font = `500 14px ${FONT}`;
    ctx.fillText('Отметок о занятиях пока нет', PAD + 18, y + 32);
    y += lessonsTableH;
  } else {
    ctx.fillStyle = '#f5f5f4';
    ctx.fillRect(PAD + 1, y + 1, INNER_W - 2, 36);
    ctx.strokeStyle = '#e7e5e4';
    ctx.beginPath();
    ctx.moveTo(PAD, y + 37);
    ctx.lineTo(PAD + INNER_W, y + 37);
    ctx.stroke();

    ctx.fillStyle = '#57534e';
    ctx.font = `700 13px ${FONT}`;
    ctx.fillText('Дата', PAD + 18, y + 24);
    ctx.fillText('Тема занятия', PAD + 135, y + 24);
    ctx.fillText('Отметка', PAD + 590, y + 24);

    const markColors = {
      present: { bg: '#d1fae5', border: '#6ee7b7', text: '#065f46' },
      absent: { bg: '#ffe4e6', border: '#fda4af', text: '#9f1239' },
      sick: { bg: '#fef3c7', border: '#fcd34d', text: '#92400e' },
      cancelled: { bg: '#e2e8f0', border: '#cbd5e1', text: '#334155' },
    };

    let ly = y + 38;
    lessonRows.forEach((row, idx) => {
      if (idx > 0) {
        ctx.strokeStyle = '#f5f5f4';
        ctx.beginPath();
        ctx.moveTo(PAD, ly);
        ctx.lineTo(PAD + INNER_W, ly);
        ctx.stroke();
      }

      ctx.fillStyle = '#292524';
      ctx.font = `700 14px ${FONT}`;
      ctx.fillText(formatDateFull(row.item.date), PAD + 18, ly + 28);

      ctx.fillStyle = '#1c1917';
      ctx.font = `600 15px ${FONT}`;
      row.topicLines.forEach((line, lIdx) => {
        ctx.fillText(line, PAD + 135, ly + 28 + lIdx * 21);
      });

      const mc = markColors[row.item.markKey] || markColors.present;
      const pillX = PAD + 590;
      const pillY = ly + 10;
      const pillW = INNER_W - 606;
      const pillH = 28;

      drawRoundRect(ctx, pillX, pillY, pillW, pillH, 10);
      ctx.fillStyle = mc.bg;
      ctx.fill();
      ctx.strokeStyle = mc.border;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = mc.text;
      ctx.font = `700 12px ${FONT}`;
      ctx.fillText(
        `${row.item.markCfg.symbol} ${row.item.markCfg.short}`,
        pillX + 10,
        pillY + 18
      );

      ly += row.rowH;
    });
    y += lessonsTableH;
  }

  y += 24;

  drawRoundRect(ctx, PAD, y, INNER_W, 52, 14);
  ctx.fillStyle = '#f5f5f4';
  ctx.fill();

  ctx.fillStyle = '#57534e';
  ctx.font = `600 12px ${FONT}`;
  ctx.fillText(
    'Правила учёта:   ✓ Был (−1 зан.)   ·   × Пропуск без справки (−1 зан.)   ·   Б Болезнь со справкой (сохраняется)   ·   О Отмена студией (сохраняется)',
    PAD + 18,
    y + 30
  );

  return canvas.toDataURL('image/jpeg', 0.94);
}

// ============================================================================
// 5. РАЗДЕЛ «ИНДИВИДУАЛЬНАЯ ИСТОРИЯ УЧЕНИКА»
// ============================================================================

function StudentHistorySection({
  studioName,
  students,
  selectedStudentId,
  onSelectStudent,
  groupsMap,
  lessons,
  studentStatsMap,
  onOpenPayment,
  onNotify,
}) {
  const [reportModal, setReportModal] = useState(null);

  const sortedStudents = useMemo(
    () =>
      [...students].sort((a, b) => a.lastName.localeCompare(b.lastName, 'ru')),
    [students]
  );

  const student = useMemo(
    () =>
      sortedStudents.find((s) => s.id === selectedStudentId) ||
      sortedStudents[0] ||
      null,
    [sortedStudents, selectedStudentId]
  );

  const stats = student ? studentStatsMap[student.id] : null;

  const studentChronology = useMemo(() => {
    if (!student) return [];
    return lessons
      .map((les) => {
        const markKey = les.attendance?.[student.id] || null;
        return {
          ...les,
          markKey,
          markCfg: markKey ? MARKS_CONFIG[markKey] : null,
        };
      })
      .filter((les) => les.markKey !== null)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [student, lessons]);

  const handleCreateJpgReport = () => {
    if (!student || !stats) return;
    const grp = groupsMap[student.groupId];
    const dataUrl = generateStudentReportJpg({
      studioName,
      student,
      group: grp,
      stats,
      chronology: studentChronology,
    });
    const safeLast = student.lastName.replace(/\s+/g, '_');
    const safeFirst = student.firstName.replace(/\s+/g, '_');
    const fileName = `Отчёт_${safeLast}_${safeFirst}_${getTodayISO()}.jpg`;

    setReportModal({ dataUrl, fileName });
    if (onNotify) {
      onNotify('Отчёт в формате JPG сформирован');
    }
  };

  const handleShareJpgReport = async () => {
    if (!reportModal || !student) return;
    try {
      const response = await fetch(reportModal.dataUrl);
      const blob = await response.blob();
      const file = new File([blob], reportModal.fileName, {
        type: 'image/jpeg',
      });

      if (
        navigator.share &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: `Отчёт: ${student.lastName} ${student.firstName}`,
          text: `Студия «${studioName}» — отчёт об оплате и посещаемости`,
          files: [file],
        });
      } else if (onNotify) {
        onNotify('Нажмите «Скачать JPG» или удерживайте картинку для отправки');
      }
    } catch {
      // Отмена отправки пользователем
    }
  };

  if (!student || !stats) {
    return (
      <div className="bg-white rounded-2xl sm:rounded-3xl p-10 text-center border border-stone-200 text-stone-500">
        Добавьте хотя бы одного ученика, чтобы открыть индивидуальную карточку.
      </div>
    );
  }

  const grp = groupsMap[student.groupId];

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 border border-stone-200/80 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1">
          <label className="text-[11px] font-bold uppercase tracking-wider text-stone-500 whitespace-nowrap">
            Карточка ученика:
          </label>
          <select
            value={student.id}
            onChange={(e) => onSelectStudent(e.target.value)}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm font-bold text-stone-900 sm:min-w-[260px]"
          >
            {sortedStudents.map((s) => (
              <option key={s.id} value={s.id}>
                {s.lastName} {s.firstName} (
                {groupsMap[s.groupId]?.name || 'Без группы'})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenPayment(student.id)}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Оплата</span>
          </button>
          <button
            type="button"
            onClick={handleCreateJpgReport}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer"
          >
            <FileImage className="w-4 h-4 shrink-0" />
            <span>Создать отчёт</span>
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-7 border border-stone-200/90 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 pb-4 border-b border-stone-200">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
              Студия «{studioName}» · Индивидуальный учёт
            </div>
            <h2 className="text-xl sm:text-3xl font-extrabold text-stone-900 mt-0.5">
              {student.lastName} {student.firstName}
            </h2>
            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs sm:text-sm text-stone-600">
              <span className="px-2.5 py-0.5 rounded-lg bg-stone-100 font-semibold text-stone-800">
                {grp ? grp.name : 'Группа не указана'}
              </span>
              {student.parentContact && <span>· {student.parentContact}</span>}
            </div>
            {student.note && (
              <p className="text-xs text-stone-500 mt-2 bg-stone-50 px-3 py-2 rounded-xl border border-stone-100 inline-block">
                Заметка педагога: {student.note}
              </p>
            )}
          </div>

          <div
            className={`px-4 py-3 rounded-2xl border text-center sm:min-w-[165px] ${
              stats.balance <= 0
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <div className="text-[11px] font-bold uppercase">Остаток занятий</div>
            <div className="text-2xl sm:text-3xl font-black mt-0.5">{stats.balance}</div>
            <div className="text-[11px] opacity-80">Бессрочный абонемент</div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200/70">
            <div className="text-[11px] text-stone-500">Оплачено всего</div>
            <div className="text-lg sm:text-xl font-extrabold text-stone-900 mt-0.5">
              {stats.totalPaid} зан.
            </div>
            <div className="text-xs font-semibold text-emerald-700 mt-0.5">
              {formatSum(stats.totalMoney)}
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200/70">
            <div className="text-[11px] text-stone-500">Использовано</div>
            <div className="text-lg sm:text-xl font-extrabold text-stone-900 mt-0.5">
              {stats.usedCount} зан.
            </div>
            <div className="text-[11px] text-stone-500 mt-0.5">
              ✓ {stats.presentCount} · × {stats.absentUnexcusedCount}
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200/70">
            <div className="text-[11px] text-stone-500">Сохранено</div>
            <div className="text-lg sm:text-xl font-extrabold text-amber-700 mt-0.5">
              {stats.savedCount} зан.
            </div>
            <div className="text-[11px] text-stone-500 mt-0.5">
              Б {stats.sickCount} · О {stats.cancelledCount}
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200/70">
            <div className="text-[11px] text-stone-500">Посл. оплата</div>
            <div className="text-sm sm:text-base font-extrabold text-stone-900 mt-1">
              {formatDateFull(stats.lastPaymentDate)}
            </div>
            <div className="text-[11px] text-stone-500 mt-0.5">
              Покупок: {stats.payments.length}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm sm:text-base font-extrabold text-stone-900">
            История оплат и абонементов
          </h3>
          {stats.payments.length === 0 ? (
            <p className="text-xs text-stone-500">
              Оплат пока не зарегистрировано.
            </p>
          ) : (
            <>
              {/* Мобильный список оплат */}
              <div className="sm:hidden space-y-2">
                {stats.payments.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-2xl bg-stone-50 border border-stone-200/80 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-stone-800">
                        {formatDateFull(p.date)} · {formatSum(p.amount)}
                      </div>
                      {p.comment && (
                        <div className="text-[11px] text-stone-500 truncate">
                          {p.comment}
                        </div>
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-extrabold shrink-0">
                      +{p.lessonsCount} зан.
                    </span>
                  </div>
                ))}
              </div>

              {/* Таблица на широких экранах */}
              <div className="hidden sm:block overflow-x-auto rounded-2xl border border-stone-200">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-stone-50 border-b border-stone-200 text-stone-600 font-bold">
                      <th className="px-3.5 py-2.5">Дата</th>
                      <th className="px-3.5 py-2.5">Занятий</th>
                      <th className="px-3.5 py-2.5">Сумма</th>
                      <th className="px-3.5 py-2.5">Комментарий</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {stats.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3.5 py-2.5 font-medium whitespace-nowrap">
                          {formatDateFull(p.date)}
                        </td>
                        <td className="px-3.5 py-2.5 font-bold text-emerald-700 whitespace-nowrap">
                          +{p.lessonsCount} зан.
                        </td>
                        <td className="px-3.5 py-2.5 font-bold whitespace-nowrap">
                          {formatSum(p.amount)}
                        </td>
                        <td className="px-3.5 py-2.5 text-stone-500">
                          {p.comment || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="space-y-2">
          <h3 className="text-sm sm:text-base font-extrabold text-stone-900">
            Хронология занятий и тем ({studentChronology.length})
          </h3>
          {studentChronology.length === 0 ? (
            <p className="text-xs text-stone-500">
              Отметок о занятиях пока нет.
            </p>
          ) : (
            <>
              {/* Мобильный список занятий для iPhone 12 */}
              <div className="sm:hidden space-y-2">
                {studentChronology.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-stone-700">
                        {formatDateFull(item.date)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold ${item.markCfg.badgeBg}`}
                      >
                        <span>{item.markCfg.symbol}</span>
                        <span>{item.markCfg.short}</span>
                      </span>
                    </div>
                    <div className="text-sm font-bold text-stone-900">
                      {item.topic}
                    </div>
                    {item.materials && (
                      <div className="text-[11px] text-stone-500">
                        Материалы: {item.materials}
                      </div>
                    )}
                    {item.notes && (
                      <div className="text-[11px] text-amber-800">
                        Заметка: {item.notes}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Таблица на широких экранах */}
              <div className="hidden sm:block overflow-x-auto rounded-2xl border border-stone-200">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-stone-50 border-b border-stone-200 text-stone-600 font-bold">
                      <th className="px-3.5 py-2.5">Дата</th>
                      <th className="px-3.5 py-2.5">Тема занятия</th>
                      <th className="px-3.5 py-2.5">Отметка</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {studentChronology.map((item) => (
                      <tr key={item.id}>
                        <td className="px-3.5 py-2.5 font-bold text-stone-700 whitespace-nowrap align-top">
                          {formatDateFull(item.date)}
                        </td>
                        <td className="px-3.5 py-2.5 align-top">
                          <div className="font-semibold text-stone-900">
                            {item.topic}
                          </div>
                          {item.materials && (
                            <div className="text-[11px] text-stone-500 mt-0.5">
                              Материалы: {item.materials}
                            </div>
                          )}
                          {item.notes && (
                            <div className="text-[11px] text-amber-800 mt-0.5">
                              Заметка: {item.notes}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap align-top">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold ${item.markCfg.badgeBg}`}
                          >
                            <span>{item.markCfg.symbol}</span>
                            <span>{item.markCfg.short}</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* МОДАЛЬНОЕ ОКНО ПРЕДПРОСМОТРА И СКАЧИВАНИЯ JPG-ОТЧЁТА */}
      {reportModal && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-5">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-2xl w-full p-4 pb-[max(1.1rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl border border-stone-200 flex flex-col max-h-[92vh] animate-sheet-up">
            <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-2 sm:hidden" />
            <div className="flex items-center justify-between pb-2.5 border-b border-stone-100 shrink-0">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-stone-900">
                  Готовый отчёт для родителя (JPG)
                </h3>
                <p className="text-xs text-stone-500">
                  Скачайте картинку или отправьте её в мессенджер
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportModal(null)}
                className="w-9 h-9 rounded-xl hover:bg-stone-100 text-stone-500 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="my-3 overflow-y-auto rounded-2xl border border-stone-200 bg-stone-100 p-2 sm:p-3 flex-1">
              <img
                src={reportModal.dataUrl}
                alt={`Отчёт: ${student.lastName} ${student.firstName}`}
                className="w-full h-auto rounded-xl shadow-sm block"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2 pt-2 border-t border-stone-100 shrink-0">
              <button
                type="button"
                onClick={handleShareJpgReport}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs sm:text-sm font-bold cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Отправить</span>
              </button>
              <a
                href={reportModal.dataUrl}
                download={reportModal.fileName}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Скачать JPG</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// МОДАЛЬНЫЕ ОКНА (BOTTOM SHEETS НА IPHONE 12 + МОДАЛКИ НА ПК)
// ============================================================================

function BackupDataModal({
  studioName,
  groups,
  students,
  lessons,
  payments,
  onClose,
  onRestore,
  onNotify,
}) {
  const fileInputRef = useRef(null);
  const [error, setError] = useState('');

  const handleExportJson = () => {
    const payload = {
      app: 'StudioJournal',
      version: 1,
      exportedAt: new Date().toISOString(),
      studioName,
      groups,
      students,
      lessons,
      payments,
    };
    const jsonString = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Журнал_${studioName.replace(/\s+/g, '_')}_${getTodayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    if (onNotify) {
      onNotify('Резервная копия сохранена на устройство');
    }
  };

  const handleImportJson = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('Неверный формат файла');
        }
        onRestore(parsed);
      } catch {
        setError('Не удалось прочитать файл резервной копии. Проверьте формат .json.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl border border-stone-200 space-y-4 animate-sheet-up">
        <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
        <div className="flex items-center justify-between pb-2 border-b border-stone-100">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-amber-600" />
            <h3 className="text-lg font-extrabold text-stone-900">
              Сохранение данных
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl hover:bg-stone-100 text-stone-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
          <div className="font-bold">✓ Автосохранение включено</div>
          <p className="text-emerald-800">
            Все группы, ученики, отметки и оплаты автоматически сохраняются в
            памяти этого браузера и не пропадают при закрытии страницы.
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200/80 text-xs text-stone-600 space-y-1">
          <div className="font-bold text-stone-800">
            Перенос между телефоном и компьютером
          </div>
          <p>
            Поскольку данные хранятся локально в браузере текущего устройства,
            раз в неделю скачивайте резервную копию — её можно переслать себе в
            Telegram и загрузить на другом устройстве.
          </p>
          <div className="pt-1 font-semibold text-stone-700">
            Сейчас в базе: {groups.length} гр., {students.length} уч.,{' '}
            {lessons.length} зан., {payments.length} оплат.
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">
            {error}
          </div>
        )}

        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={handleExportJson}
            className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Скачать резервную копию (.json)</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJson}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Загрузить из файла (.json)</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function LessonFormModal({
  groups,
  initialLesson,
  defaultGroupId,
  onClose,
  onSave,
}) {
  const [date, setDate] = useState(initialLesson?.date || getTodayISO());
  const [groupId, setGroupId] = useState(
    initialLesson?.groupId || defaultGroupId || groups[0]?.id || ''
  );
  const [topic, setTopic] = useState(initialLesson?.topic || '');
  const [materials, setMaterials] = useState(initialLesson?.materials || '');
  const [technique, setTechnique] = useState(initialLesson?.technique || '');
  const [notes, setNotes] = useState(initialLesson?.notes || '');
  const [error, setError] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!date) {
      setError('Укажите дату занятия');
      return;
    }
    if (!groupId) {
      setError('Выберите группу');
      return;
    }
    if (!topic.trim()) {
      setError('Укажите тему занятия');
      return;
    }
    onSave({
      ...(initialLesson || {}),
      date,
      groupId,
      topic: topic.trim(),
      materials: materials.trim(),
      technique: technique.trim(),
      notes: notes.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl border border-stone-200 space-y-3.5 max-h-[92vh] overflow-y-auto animate-sheet-up"
      >
        <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
        <div className="flex items-center justify-between pb-2 border-b border-stone-100">
          <h3 className="text-lg font-extrabold text-stone-900">
            {initialLesson ? 'Редактировать занятие' : 'Новое занятие'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl hover:bg-stone-100 text-stone-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-stone-700 mb-1">
              Дата занятия *
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-stone-700 mb-1">
              Группа *
            </label>
            <select
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm font-medium"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Тема занятия *
          </label>
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Например: Зимний лес. Рисуем гуашью"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Материалы
          </label>
          <input
            type="text"
            value={materials}
            onChange={(e) => setMaterials(e.target.value)}
            placeholder="Гуашь, бумага А3, кисти №8 и №3"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Техника выполнения
          </label>
          <input
            type="text"
            value={technique}
            onChange={(e) => setTechnique(e.target.value)}
            placeholder="Живопись гуашью / аппликация / пастель"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Дополнительные заметки
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Комментарии по ходу урока..."
            className="w-full px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
        </div>

        <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-semibold cursor-pointer"
          >
            Отмена
          </button>
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold cursor-pointer"
          >
            Сохранить
          </button>
        </div>
      </form>
    </div>
  );
}

function CancelLessonModal({ lesson, groupName, onClose, onConfirm }) {
  const [reason, setReason] = useState('Болезнь преподавателя');
  const [reschedule, setReschedule] = useState(true);
  const [newDate, setNewDate] = useState('');
  const [newTopic, setNewTopic] = useState(lesson.topic);

  const handleSubmit = (e) => {
    e.preventDefault();
    onConfirm({
      lessonId: lesson.id,
      reason: reason.trim(),
      reschedule,
      newDate,
      newTopic,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl border border-stone-200 space-y-3.5 max-h-[92vh] overflow-y-auto animate-sheet-up"
      >
        <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
        <div className="flex items-center justify-between pb-2 border-b border-stone-100">
          <h3 className="text-lg font-extrabold text-stone-900">
            Отмена занятия преподавателем
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl hover:bg-stone-100 text-stone-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-100 border border-slate-200 text-xs text-slate-700 space-y-1">
          <div className="font-bold text-slate-900">
            {formatDateFull(lesson.date)} · {groupName}
          </div>
          <div>Тема: «{lesson.topic}»</div>
          <div className="text-emerald-700 font-semibold pt-1">
            ✓ Всем ученикам группы автоматически проставится «О» — остатки
            абонементов полностью сохранятся.
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Причина отмены
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Например: Болезнь преподавателя / форс-мажор"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
        </div>

        <label className="min-h-[44px] flex items-center gap-2.5 p-3 rounded-2xl bg-amber-50/70 border border-amber-200 cursor-pointer">
          <input
            type="checkbox"
            checked={reschedule}
            onChange={(e) => setReschedule(e.target.checked)}
            className="w-4 h-4 accent-amber-600"
          />
          <span className="text-xs sm:text-sm font-bold text-stone-800">
            Сразу перенести занятие на новую дату
          </span>
        </label>

        {reschedule && (
          <div className="space-y-3 pl-2.5 border-l-2 border-amber-300">
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Новая дата проведения
              </label>
              <input
                type="date"
                required={reschedule}
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Тема перенесённого занятия (можно изменить)
              </label>
              <input
                type="text"
                value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-semibold cursor-pointer"
          >
            Назад
          </button>
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold cursor-pointer"
          >
            Подтвердить
          </button>
        </div>
      </form>
    </div>
  );
}

function StudentFormModal({ groups, initialStudent, onClose, onSave }) {
  const [lastName, setLastName] = useState(initialStudent?.lastName || '');
  const [firstName, setFirstName] = useState(initialStudent?.firstName || '');
  const [groupId, setGroupId] = useState(
    initialStudent?.groupId || groups[0]?.id || ''
  );
  const [parentContact, setParentContact] = useState(
    initialStudent?.parentContact || ''
  );
  const [note, setNote] = useState(initialStudent?.note || '');
  const [error, setError] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!lastName.trim() || !firstName.trim()) {
      setError('Укажите фамилию и имя ученика');
      return;
    }
    onSave({
      ...(initialStudent || {}),
      lastName: lastName.trim(),
      firstName: firstName.trim(),
      groupId,
      parentContact: parentContact.trim(),
      note: note.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl border border-stone-200 space-y-3.5 max-h-[92vh] overflow-y-auto animate-sheet-up"
      >
        <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
        <div className="flex items-center justify-between pb-2 border-b border-stone-100">
          <h3 className="text-lg font-extrabold text-stone-900">
            {initialStudent ? 'Редактировать ученика' : 'Новый ученик'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl hover:bg-stone-100 text-stone-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-stone-700 mb-1">
              Фамилия *
            </label>
            <input
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Каримова"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-stone-700 mb-1">
              Имя *
            </label>
            <input
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="Амина"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Группа
          </label>
          <select
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm font-medium"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Контакт для связи (телефон, имя родителя)
          </label>
          <input
            type="text"
            value={parentContact}
            onChange={(e) => setParentContact(e.target.value)}
            placeholder="+998 90 123-45-67 (мама Дильноза)"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Заметка преподавателя
          </label>
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Особенности, любимые материалы..."
            className="w-full px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
        </div>

        <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-semibold cursor-pointer"
          >
            Отмена
          </button>
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold cursor-pointer"
          >
            Сохранить
          </button>
        </div>
      </form>
    </div>
  );
}

function GroupsManageModal({
  groups,
  students,
  onClose,
  onAddGroup,
  onDeleteGroup,
}) {
  const [name, setName] = useState('');
  const [schedule, setSchedule] = useState('');

  const handleAdd = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onAddGroup(name.trim(), schedule.trim());
    setName('');
    setSchedule('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl border border-stone-200 space-y-4 max-h-[90vh] overflow-y-auto animate-sheet-up">
        <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
        <div className="flex items-center justify-between pb-2 border-b border-stone-100">
          <h3 className="text-lg font-extrabold text-stone-900">
            Группы студии
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl hover:bg-stone-100 text-stone-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2 max-h-52 overflow-y-auto">
          {groups.map((g) => {
            const count = students.filter((s) => s.groupId === g.id).length;
            return (
              <div
                key={g.id}
                className="flex items-center justify-between p-3 rounded-2xl bg-stone-50 border border-stone-200/80"
              >
                <div>
                  <div className="text-sm font-bold text-stone-900">{g.name}</div>
                  <div className="text-xs text-stone-500">
                    {g.schedule || 'Без расписания'} · Учеников: {count}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteGroup(g.id)}
                  className="w-9 h-9 rounded-xl hover:bg-rose-100 text-stone-400 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                  title="Удалить группу"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>

        <form
          onSubmit={handleAdd}
          className="pt-3 border-t border-stone-100 space-y-2.5"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-stone-500">
            Добавить новую группу
          </div>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Название (например: Вечерняя группа)"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
          <input
            type="text"
            value={schedule}
            onChange={(e) => setSchedule(e.target.value)}
            placeholder="Дни и время (например: Пн, Ср · 18:00)"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
          <button
            type="submit"
            className="w-full min-h-[46px] py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold cursor-pointer"
          >
            Добавить группу
          </button>
        </form>
      </div>
    </div>
  );
}

function PaymentFormModal({
  students,
  groupsMap,
  defaultStudentId,
  onClose,
  onSave,
}) {
  const sortedStudents = useMemo(
    () =>
      [...students].sort((a, b) => a.lastName.localeCompare(b.lastName, 'ru')),
    [students]
  );

  const [studentId, setStudentId] = useState(
    defaultStudentId || sortedStudents[0]?.id || ''
  );
  const [date, setDate] = useState(getTodayISO());
  const [lessonsCount, setLessonsCount] = useState(12);
  const [amount, setAmount] = useState('600000');
  const [comment, setComment] = useState('Стандартный абонемент на 12 занятий');
  const [error, setError] = useState('');

  const handlePreset = (count) => {
    setLessonsCount(count);
    if (count === 12) {
      setAmount('600000');
      setComment('Стандартный абонемент на 12 занятий');
    } else if (count === 8) {
      setAmount('440000');
      setComment('Абонемент на 8 занятий');
    } else {
      setComment(`Индивидуальный абонемент на ${count} зан.`);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!studentId) {
      setError('Выберите ученика');
      return;
    }
    const parsedCount = Number(lessonsCount);
    if (!parsedCount || parsedCount <= 0) {
      setError('Укажите корректное количество занятий');
      return;
    }
    onSave({
      studentId,
      date,
      lessonsCount: parsedCount,
      amount: Number(amount) || 0,
      comment: comment.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl border border-stone-200 space-y-3.5 max-h-[92vh] overflow-y-auto animate-sheet-up"
      >
        <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
        <div className="flex items-center justify-between pb-2 border-b border-stone-100">
          <h3 className="text-lg font-extrabold text-stone-900">
            Оформление абонемента
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl hover:bg-stone-100 text-stone-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Ученик *
          </label>
          <select
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm font-bold"
          >
            {sortedStudents.map((s) => (
              <option key={s.id} value={s.id}>
                {s.lastName} {s.firstName} (
                {groupsMap[s.groupId]?.name || 'Без группы'})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1.5">
            Количество занятий (абонемент бессрочный)
          </label>
          <div className="grid grid-cols-3 gap-2 mb-2">
            <button
              type="button"
              onClick={() => handlePreset(12)}
              className={`min-h-[42px] py-2 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                Number(lessonsCount) === 12
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
              }`}
            >
              12 занятий
            </button>
            <button
              type="button"
              onClick={() => handlePreset(8)}
              className={`min-h-[42px] py-2 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                Number(lessonsCount) === 8
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
              }`}
            >
              8 занятий
            </button>
            <button
              type="button"
              onClick={() => handlePreset(4)}
              className={`min-h-[42px] py-2 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                Number(lessonsCount) !== 12 && Number(lessonsCount) !== 8
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
              }`}
            >
              Другое
            </button>
          </div>
          <input
            type="number"
            min={1}
            max={200}
            value={lessonsCount}
            onChange={(e) => setLessonsCount(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm font-bold"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-stone-700 mb-1">
              Дата оплаты
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-stone-700 mb-1">
              Сумма (в сумах)
            </label>
            <input
              type="number"
              min={0}
              step={1000}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="600000"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm font-bold"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Комментарий
          </label>
          <input
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Наличные / перевод на карту / заметка"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-stone-50 border border-stone-200 text-base sm:text-sm"
          />
        </div>

        <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-semibold cursor-pointer"
          >
            Отмена
          </button>
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer"
          >
            Зачислить
          </button>
        </div>
      </form>
    </div>
  );
}