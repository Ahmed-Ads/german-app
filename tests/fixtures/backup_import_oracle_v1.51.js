/*!
 * Backup-import oracle for differential tests.
 * Source tag: v1.51-stage3-storage-port
 * Source commit: 8fdebcd2af90e166c534387a9e65daad994fc650
 * Extracted functions: validateBackupData, importBackup
 * Body SHA-256: 87777eae42f9decbbe1c6fb47d684b03b84de6ea3a69f964470bd1c825beec8c
 *
 * Regenerate: node tools/extract_backup_oracle.js v1.51-stage3-storage-port
 * Manual use only: tests load this fixture and never run git or this tool.
 * The body below is verbatim index.html source; do not edit it by hand.
 */
function validateBackupData(data, categoriesList = (typeof CATEGORIES !== 'undefined' ? CATEGORIES : [])){
  if(!data || typeof data !== 'object' || Array.isArray(data)){
    return { valid: false, error: 'الملف غير صالح: لا يحتوي على كائن بيانات صالح (JSON Object).' };
  }

  const knownCatIds = new Set(categoriesList.map(c => c.id));
  const catWordCounts = new Map(categoriesList.map(c => [c.id, c.words ? c.words.length : 0]));
  const validModes = new Set(typeof PROGRESS_MODES !== 'undefined' ? PROGRESS_MODES : ['mcq', 'written', 'article', 'plural', 'listen', 'conj']);
  const legacyMap = (typeof SyncMergePolicy !== 'undefined' && SyncMergePolicy && SyncMergePolicy.LEGACY_INDEX_IDS) || null;
  const maxLegacyWords = (catId) => Math.max(catWordCounts.get(catId) || 0, (legacyMap && legacyMap[catId] ? legacyMap[catId].length : 0));

  const hasProgress = data.progress !== undefined;
  const hasStats = data.stats !== undefined;
  const hasStarred = data.starred !== undefined;
  const hasSrs = data.srs !== undefined;
  const hasGoal = data.dailyGoal !== undefined;

  if(!hasProgress && !hasStats && !hasStarred && !hasSrs && !hasGoal){
    return { valid: false, error: 'الملف غير صالح أو فارغ: لا يحتوي على أي حقول تقدم صالحة (progress, stats, starred, srs, dailyGoal).' };
  }

  // 1. Progress validation
  if(hasProgress){
    if(typeof data.progress !== 'object' || data.progress === null || Array.isArray(data.progress)){
      return { valid: false, error: 'حقل التقدم (progress) غير صالح أو فارغ.' };
    }
    for(const [catId, catVal] of Object.entries(data.progress)){
      if(!knownCatIds.has(catId)){
        return { valid: false, error: `القسم «${catId}» في بيانات التقدم غير معروف في التطبيق.` };
      }
      if(typeof catVal !== 'object' || catVal === null || Array.isArray(catVal)){
        return { valid: false, error: `بيانات القسم «${catId}» غير صالحة.` };
      }
      const maxWords = catWordCounts.get(catId) || 0;
      for(const [mKey, mVal] of Object.entries(catVal)){
        if(mKey === 'coreAcked'){
          if(typeof mVal !== 'boolean') return { valid: false, error: `حقل coreAcked في القسم «${catId}» غير صالح.` };
          continue;
        }
        if(!validModes.has(mKey)){
          return { valid: false, error: `الوضع «${mKey}» في القسم «${catId}» غير معروف.` };
        }
        if(typeof mVal !== 'object' || mVal === null || Array.isArray(mVal)){
          return { valid: false, error: `بيانات الوضع «${mKey}» في القسم «${catId}» غير صالحة.` };
        }
        if(mVal.unlocked !== undefined && (!Number.isInteger(mVal.unlocked) || mVal.unlocked < 0 || mVal.unlocked > maxWords + 50)){
          return { valid: false, error: `عدد الكلمات المفتوحة في «${catId}/${mKey}» غير صالح.` };
        }
        if(mVal.counts !== undefined){
          if(typeof mVal.counts !== 'object' || mVal.counts === null || Array.isArray(mVal.counts)){
            return { valid: false, error: `عدادات الكلمات في «${catId}/${mKey}» غير صالحة.` };
          }
          for(const [keyStr, cnt] of Object.entries(mVal.counts)){
            if(/^\d+$/.test(keyStr)){
              const wIdx = parseInt(keyStr, 10);
              if(!Number.isInteger(wIdx) || wIdx < 0 || wIdx >= maxLegacyWords(catId)){
                return { valid: false, error: `فهرس الكلمة (${keyStr}) في القسم «${catId}» خارج نطاق القسم.` };
              }
            } else if(keyStr.startsWith(catId + '.') && keyStr.slice(catId.length + 1).length > 0 && /^[a-z0-9_.-]+$/.test(keyStr.slice(catId.length + 1))){
              // Valid word ID
            } else {
              return { valid: false, error: `معرف الكلمة (${keyStr}) في «${catId}» ليس معرفاً مستقراً صالحاً.` };
            }
            if(!Number.isInteger(cnt) || cnt < 0 || cnt > 10000){
              return { valid: false, error: `قيمة العداد للكلمة (${keyStr}) في «${catId}/${mKey}» غير صالحة.` };
            }
          }
        }
      }
    }
  }

  // 2. Stats validation
  if(hasStats){
    if(typeof data.stats !== 'object' || data.stats === null || Array.isArray(data.stats)){
      return { valid: false, error: 'حقل الإحصائيات (stats) غير صالح أو فارغ.' };
    }
    const numFields = ['current', 'longest', 'totalAnswered', 'totalCorrect'];
    for(const f of numFields){
      if(data.stats[f] !== undefined && (!Number.isInteger(data.stats[f]) || data.stats[f] < 0)){
        return { valid: false, error: `حقل الإحصائيات «${f}» يجب أن يكون عدداً صحيحاً غير سالب.` };
      }
    }
    if(data.stats.todayCount !== undefined && (!Number.isInteger(data.stats.todayCount) || data.stats.todayCount < 0)){
      return { valid: false, error: 'قيمة إنجاز اليوم في الإحصائيات غير صالحة.' };
    }
    if(data.stats.totalCorrect !== undefined && data.stats.totalAnswered !== undefined && data.stats.totalCorrect > data.stats.totalAnswered){
      return { valid: false, error: 'عدد الإجابات الصحيحة لا يمكن أن يتجاوز إجمالي الإجابات.' };
    }
    if(data.stats.lastDate !== undefined && data.stats.lastDate !== null && typeof data.stats.lastDate !== 'string'){
      return { valid: false, error: 'تاريخ آخر تدريب في الإحصائيات غير صالح.' };
    }
  }

  // 3. Starred validation
  if(hasStarred){
    if(!Array.isArray(data.starred)){
      return { valid: false, error: 'حقل المفضلة (starred) يجب أن يكون مصفوفة.' };
    }
    for(const item of data.starred){
      if(typeof item !== 'string'){
        return { valid: false, error: 'عنصر في المفضلة بصيغة غير صالحة.' };
      }
      if(/^[a-z0-9-]+_\d+$/.test(item)){
        const lastIdx = item.lastIndexOf('_');
        const catId = item.slice(0, lastIdx);
        const idxStr = item.slice(lastIdx + 1);
        if(!knownCatIds.has(catId)){
          return { valid: false, error: `القسم «${catId}» في المفضلة غير معروف في التطبيق.` };
        }
        const idx = parseInt(idxStr, 10);
        if(!Number.isInteger(idx) || idx < 0 || idx >= maxLegacyWords(catId)){
          return { valid: false, error: `فهرس الكلمة «${item}» في المفضلة خارج نطاق القسم.` };
        }
      } else if(item.includes('.')){
        const dotIdx = item.indexOf('.');
        const catId = item.slice(0, dotIdx);
        const slug = item.slice(dotIdx + 1);
        if(!knownCatIds.has(catId)){
          return { valid: false, error: `القسم «${catId}» في المفضلة غير معروف في التطبيق.` };
        }
        if(!slug || !/^[a-z0-9_.-]+$/.test(slug)){
          return { valid: false, error: `معرّف الكلمة المميزة «${item}» ليس معرفاً مستقراً صالحاً.` };
        }
      } else {
        return { valid: false, error: `معرّف الكلمة المميزة «${item}» ليس معرفاً مستقراً صالحاً.` };
      }
    }
  }

  // 4. Srs validation
  if(hasSrs){
    if(typeof data.srs !== 'object' || data.srs === null || Array.isArray(data.srs)){
      return { valid: false, error: 'حقل التكرار المتباعد (srs) غير صالح.' };
    }
    for(const [k, rec] of Object.entries(data.srs)){
      if(/^[a-z0-9-]+_\d+$/.test(k)){
        const lastIdx = k.lastIndexOf('_');
        const catId = k.slice(0, lastIdx);
        const idxStr = k.slice(lastIdx + 1);
        if(!knownCatIds.has(catId)) return { valid: false, error: `قسم SRS «${catId}» غير معروف.` };
        const idx = parseInt(idxStr, 10);
        if(!Number.isInteger(idx) || idx < 0 || idx >= maxLegacyWords(catId)){
          return { valid: false, error: `فهرس الكلمة «${k}» في SRS خارج نطاق القسم.` };
        }
      } else if(k.includes('.')){
        const dotIdx = k.indexOf('.');
        const catId = k.slice(0, dotIdx);
        const slug = k.slice(dotIdx + 1);
        if(!knownCatIds.has(catId)) return { valid: false, error: `قسم SRS «${catId}» غير معروف.` };
        if(!slug || !/^[a-z0-9_.-]+$/.test(slug)){
          return { valid: false, error: `مفتاح SRS «${k}» ليس معرفاً مستقراً صالحاً.` };
        }
      } else {
        return { valid: false, error: `مفتاح SRS «${k}» ليس معرفاً مستقراً صالحاً.` };
      }
      if(typeof rec !== 'object' || rec === null || Array.isArray(rec)){
        return { valid: false, error: `سجل SRS للكلمة «${k}» غير صالح.` };
      }
      if(rec.box !== undefined && (!Number.isInteger(rec.box) || rec.box < 0 || rec.box > 4)){
        return { valid: false, error: `رقم صندوق SRS للكلمة «${k}» يجب أن يكون بين 0 و 4.` };
      }
      if(rec.lastDate !== undefined && typeof rec.lastDate !== 'string'){
        return { valid: false, error: `تاريخ المراجعة السابق للكلمة «${k}» غير صالح.` };
      }
      if(rec.nextDate !== undefined && typeof rec.nextDate !== 'string'){
        return { valid: false, error: `تاريخ المراجعة القادم للكلمة «${k}» غير صالح.` };
      }
    }
  }

  // 5. DailyGoal validation
  if(hasGoal){
    const g = typeof data.dailyGoal === 'object' && data.dailyGoal !== null ? data.dailyGoal.target : data.dailyGoal;
    const numG = Number(g);
    if(isNaN(numG) || !Number.isInteger(numG) || numG < 5 || numG > 200){
      return { valid: false, error: 'الهدف اليومي (dailyGoal) يجب أن يكون عدداً صحيحاً بين 5 و 200 كلمة.' };
    }
  }

  return { valid: true };
}

function importBackup(jsonStr){
  let data;
  try {
    data = JSON.parse(jsonStr);
  } catch(e){
    alert('فشل استيراد النسخة الاحتياطية:\nالملف ليس بتنسيق JSON صالح.');
    return;
  }

  const valRes = validateBackupData(data);
  if(!valRes.valid){
    alert('فشل استيراد النسخة الاحتياطية:\n' + valRes.error);
    return;
  }

  if(typeof SyncMergePolicy !== 'undefined' && typeof SyncMergePolicy.migrateLegacyUserData === 'function'){
    data = SyncMergePolicy.migrateLegacyUserData(data, CATEGORIES);
  }

  const allActiveWordIds = new Set();
  CATEGORIES.forEach(c => {
    if(Array.isArray(c.words)) c.words.forEach(w => { if(w && w.id) allActiveWordIds.add(w.id); });
  });

  const catProgressCount = data.progress ? Object.keys(data.progress).length : 0;
  const starredCount = data.starred ? data.starred.length : 0;
  const srsCount = data.srs ? Object.keys(data.srs).length : 0;

  const confirmMsg =
    `تنبيه: استعادة النسخة الاحتياطية ستستبدل تقدّمك الحالي في التطبيق!\n\n` +
    `ملخص البيانات المراد استيرادها:\n` +
    `• أقسام تحتوي على تقدّم: ${catProgressCount}\n` +
    `• كلمات محفوظة في المفضلة: ${starredCount}\n` +
    `• كلمات في نظام التكرار الذكي (SRS): ${srsCount}\n\n` +
    `ملاحظة: سيحاول المتصفح تنزيل نسخة احتياطية وقائية لبياناتك الحالية قبل البدء (إذا كانت التنزيلات التلقائية مسموحة).\n` +
    `هل ترغب في المتابعة والاستبدال الآن؟`;

  if(!confirm(confirmMsg)) return;

  // Auto-backup download before overwrite
  try {
    exportBackup(true);
  } catch(e){
    console.error('فشل إنشاء النسخة الاحتياطية التلقائية قبل الاستبدال:', e);
    const proceedWithoutBackup = confirm(
      'تعذر تنزيل نسخة احتياطية وقائية من بياناتك الحالية تلقائياً (قد تكون التنزيلات التلقائية محظورة في متصفحك).\n\n' +
      'هل ترغب في متابعة الاستبدال وحذف بياناتك الحالية على أي حال دون حفظ نسخة وقائية؟'
    );
    if(!proceedWithoutBackup) return;
  }

  // Overwrite state safely
  if(data.progress !== undefined && typeof data.progress === 'object' && data.progress !== null){
    const cleanProg = {};
    const catMap = new Map(CATEGORIES.map(c => [c.id, c]));
    for(const [catId, catVal] of Object.entries(data.progress)){
      if(!catMap.has(catId) || typeof catVal !== 'object' || catVal === null) continue;
      const cat = catMap.get(catId);
      const maxWords = cat && Array.isArray(cat.words) ? cat.words.length : 0;
      const cleanCat = {};
      for(const [m, mVal] of Object.entries(catVal)){
        if(m === 'coreAcked'){
          cleanCat[m] = mVal;
        } else if(typeof mVal === 'object' && mVal !== null){
          let unlocked = Number.isInteger(mVal.unlocked) ? Math.max(0, mVal.unlocked) : 0;
          unlocked = Math.min(unlocked, maxWords);
          const cleanM = { unlocked, counts: {} };
          if(mVal.coreAcked !== undefined) cleanM.coreAcked = mVal.coreAcked;
          if(typeof mVal.counts === 'object' && mVal.counts !== null){
            for(const [k, cnt] of Object.entries(mVal.counts)){
              if(!Number.isInteger(cnt) || cnt < 0) continue;
              if(allActiveWordIds.has(k)) cleanM.counts[k] = cnt;
            }
          }
          cleanCat[m] = cleanM;
        }
      }
      cleanProg[catId] = cleanCat;
    }
    progress = cleanProg;
    appStorage.set(STORAGE_KEYS.PROGRESS, JSON.stringify(progress));
    appStorage.set(LEGACY_PROGRESS_KEY, JSON.stringify(progress));
  }
  if(data.stats !== undefined){
    stats = data.stats;
    appStorage.set(STORAGE_KEYS.STATS, JSON.stringify(stats));
    appStorage.set(LEGACY_STATS_KEY, JSON.stringify(stats));
  }
  if(data.starred !== undefined){
    starredSet = new Set((data.starred || []).filter(item => allActiveWordIds.has(item)));
    saveStarredSoon();
  }
  if(data.srs !== undefined && typeof data.srs === 'object' && data.srs !== null){
    const cleanSrs = {};
    for(const [k, v] of Object.entries(data.srs)){
      if(allActiveWordIds.has(k)) cleanSrs[k] = v;
    }
    srsStore = cleanSrs;
    saveSrsSoon();
  }
  if(typeof appStorage !== 'undefined' && appStorage){
    appStorage.set(DATA_FORMAT_KEY, '2');
  }
  if(data.dailyGoal !== undefined){
    if(typeof data.dailyGoal === 'object' && data.dailyGoal !== null){
      setDailyGoal(Number(data.dailyGoal.target) || 20, true, data.dailyGoal.updatedAt || '');
    } else {
      setDailyGoal(Number(data.dailyGoal), true);
    }
  }

  showToast('تمت استعادة النسخة الاحتياطية بنجاح 🎉');
  render();
}
