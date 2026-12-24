import assert from 'node:assert/strict'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readdir, readFile } from 'node:fs/promises'
import { load } from 'cheerio'

const server = await createServer({ server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error' })
try {
  const dataModule = await server.ssrLoadModule('/src/data.ts')
  const { default: StrategyPlan } = await server.ssrLoadModule('/src/StrategyPlan.tsx')
  const { default: AnyaPage } = await server.ssrLoadModule('/src/AnyaPage.tsx')
  const { default: TaskDetail } = await server.ssrLoadModule('/src/TaskDetail.tsx')
  const { default: TaskForm } = await server.ssrLoadModule('/src/TaskForm.tsx')
  const { default: TaskCard } = await server.ssrLoadModule('/src/TaskCard.tsx')
  const { default: ProfilePage } = await server.ssrLoadModule('/src/ProfilePage.tsx')
  const { default: PlanOverview } = await server.ssrLoadModule('/src/PlanOverview.tsx')
  const { HomeworkCard } = await server.ssrLoadModule('/src/HomeworkPage.tsx')
  const { GroupsPage } = await server.ssrLoadModule('/src/GroupViews.tsx')
  const { motionScrollBehavior } = await server.ssrLoadModule('/src/motion.ts')
  const { safeExternalUrl } = await server.ssrLoadModule('/src/safeExternalUrl.ts')
  const { normalizeData, applyApprovalStatus, applyHomeworkPatch, archiveTask, recallApproval, studentTasks, needsAnyaApproval, nearestTask, dateLabel, today, planProgress, curriculumProgress, taskColumn, homeworkText, addCalendarMonths } = dataModule
  const { mergeStrategies } = await server.ssrLoadModule('/src/strategyImport.ts')
  const staticRoot = new URL('../public/', import.meta.url)
  const staticFiles = (await readdir(staticRoot, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile()).map(entry => entry.name).sort()
  assert.deepEqual(staticFiles, ['brand-star.svg', 'demo-portraits.png'])
  const seed = JSON.parse(await readFile(new URL('../../migration-sources/strategies/strategy-seed.json', import.meta.url), 'utf8'))
  const seeded = mergeStrategies(dataModule.emptyData(), seed)
  assert.equal(seeded.groups.length, 4)
  assert.equal(seeded.students.length, 19)
  assert.equal(seeded.sections.length, 90)
  assert.equal(seeded.tasks.length, 749)
  assert.deepEqual(seeded.groups.map(g=>[g.name,g.startsAt,g.endsAt]), [
    ['Группа 1','2026-08-03','2027-01-18'],
    ['Группа 2','2026-09-07','2027-03-07'],
    ['Группа 3','2026-09-17','2027-03-17'],
    ['Группа 4','2026-10-01','2027-04-01'],
  ])
  assert.equal(addCalendarMonths('2024-08-31',6),'2025-02-28')
  assert.equal(seeded.tasks.filter(t=>t.studyStatus==='done').length,384)
  assert.equal(seeded.tasks.filter(t=>t.studyStatus==='hold').length,131)
  assert.equal(seeded.tasks.filter(t=>t.studyStatus==='in_progress').length,110)
  assert.equal(seeded.tasks.filter(t=>t.studyStatus==='not_started').length,124)
  assert.equal(mergeStrategies(seeded, seed).tasks.length, 749)
  const partlyImported={...seeded,sections:seeded.sections.slice(1),tasks:seeded.tasks.slice(1)}
  const restored=mergeStrategies(partlyImported,seed)
  assert.equal(restored.sections.length,90)
  assert.equal(restored.tasks.length,749)
  assert.equal(mergeStrategies(restored,seed).tasks.length,749)
  const edited={...seeded,tasks:seeded.tasks.map((task,index)=>index===0?{...task,title:'Моя правка',studyStatus:'hold'}:task)}
  const afterMerge=mergeStrategies(edited,seed)
  assert.equal(afterMerge.tasks[0].title,'Моя правка')
  assert.equal(afterMerge.tasks[0].studyStatus,'hold')
  assert.equal(afterMerge.tasks.length,749)
  const datedRoundTrip=normalizeData(JSON.parse(JSON.stringify({
    ...seeded,
    tasks:seeded.tasks.map((task,index)=>index===0?{...task,dueAt:'2026-11-01'}:task),
    meetings:[{id:'meeting-date',studentId:seeded.students[0].id,date:'2026-10-22',title:'Встреча',summary:'Итоги',createdAt:'2026-10-22T09:00:00.000Z'}],
    homeworks:[{id:'homework-date',studentId:seeded.students[0].id,title:'ДЗ',text:'Текст',items:[],status:'accepted',issuedAt:'2026-10-20T09:00:00.000Z',submittedAt:'2026-10-21T09:00:00.000Z',reviewedAt:'2026-10-22T09:00:00.000Z',workUrl:'https://example.com/work',comment:'Принято',dueAt:'',createdAt:'2026-10-19T09:00:00.000Z'}],
  })))
  assert.deepEqual(datedRoundTrip.groups.map(group=>[group.startsAt,group.endsAt]),seeded.groups.map(group=>[group.startsAt,group.endsAt]))
  assert.equal(datedRoundTrip.tasks[0].dueAt,'2026-11-01')
  assert.equal(datedRoundTrip.meetings[0].date,'2026-10-22')
  assert.deepEqual([datedRoundTrip.homeworks[0].issuedAt,datedRoundTrip.homeworks[0].submittedAt,datedRoundTrip.homeworks[0].reviewedAt],['2026-10-20T09:00:00.000Z','2026-10-21T09:00:00.000Z','2026-10-22T09:00:00.000Z'])
  const previousStorage=globalThis.localStorage
  const browserStore=new Map([[dataModule.STORAGE_KEY,JSON.stringify(edited)]])
  globalThis.localStorage={getItem:key=>browserStore.get(key)??null,setItem:(key,value)=>browserStore.set(key,value)}
  try {
    assert.equal(dataModule.loadData().tasks[0].title,'Моя правка')
    assert.equal(JSON.parse(browserStore.get(dataModule.PRE_SECTION_BACKUP_KEY)).tasks[0].title,'Моя правка')
  } finally { globalThis.localStorage=previousStorage }
  const corruptStore=new Map([[dataModule.STORAGE_KEY,'{"version":3,"tasks":']])
  globalThis.localStorage={getItem:key=>corruptStore.get(key)??null,setItem:(key,value)=>corruptStore.set(key,value)}
  try {
    const recovered=dataModule.loadData()
    assert.deepEqual(recovered,dataModule.emptyData())
    assert.ok([...corruptStore.entries()].some(([key,value])=>key.startsWith(`${dataModule.STORAGE_KEY}-recovery-`)&&value==='{"version":3,"tasks":'))
  } finally { globalThis.localStorage=previousStorage }
  const malformedNested=JSON.stringify({version:3,groups:[],students:[],tasks:[{id:'bad',studentId:'student',title:'Задача',description:{html:'<img onerror=alert(1)>'}}]})
  const malformedStore=new Map([[dataModule.STORAGE_KEY,malformedNested]])
  globalThis.localStorage={getItem:key=>malformedStore.get(key)??null,setItem:(key,value)=>malformedStore.set(key,value)}
  try {
    assert.deepEqual(dataModule.loadData(),dataModule.emptyData())
    assert.ok([...malformedStore.values()].includes(malformedNested))
  } finally { globalThis.localStorage=previousStorage }
  const legacy = normalizeData({ version: 1, groups: [], students: [], tasks: [
    { id: 'old', studentId: 'student', title: 'Старое задание', status: 'progress', dueAt: '', description: 'Инструкция', comments: '', materials: [], url: '' },
  ] })
  assert.equal(legacy.tasks.length, 1)
  assert.equal(taskColumn(legacy.tasks[0]), 'progress')
  assert.equal(nearestTask([{...legacy.tasks[0],id:'later',order:2,dueAt:'2020-01-01'},{...legacy.tasks[0],id:'first',order:1,dueAt:'2030-01-01'}]).id, 'first')
  const stageSections = [{ id: 'practice', title: '02 Практика' }, { id: 'portfolio', title: '03 Портфолио' }]
  const practiceFirst = [{...legacy.tasks[0],id:'exercise',order:1,sectionId:'practice',studyStatus:'not_started'},{...legacy.tasks[0],id:'case',order:2,sectionId:'portfolio',studyStatus:'not_started'}]
  assert.equal(nearestTask(practiceFirst, stageSections).id, 'case')
  assert.equal(nearestTask(practiceFirst.slice(0, 1), stageSections).id, 'exercise')
  // Positions repeat in every section: the section order decides first.
  const orderedSections = [{ id: 'replies', title: '04 Отклики', order: 3 }, { id: 'intro', title: '01 Введение', order: 0 }]
  const sameOrder = [{...legacy.tasks[0],id:'reply',order:0,sectionId:'replies',studyStatus:'not_started'},{...legacy.tasks[0],id:'start',order:1,sectionId:'intro',studyStatus:'not_started'}]
  assert.equal(nearestTask(sameOrder, orderedSections).id, 'start')
  assert.equal(nearestTask([{...sameOrder[0],studyStatus:'in_progress'}, sameOrder[1]], orderedSections).id, 'reply')
  assert.match(dateLabel('2020-01-15'), /2020/)
  assert.doesNotMatch(dateLabel(today()), /\d{4}/)
  const { parseRoute, routeHash } = await server.ssrLoadModule('/src/route.ts')
  for (const hash of ['#/', '#/groups', '#/groups/g-1', '#/students', '#/students/s-1', '#/students/s-1/notes', '#/homework', '#/anya', '#/profile']) assert.equal(routeHash(parseRoute(hash)), hash)
  for (const hash of ['', '#/nope', '#/constructor', '#/%E0%A4%A']) assert.equal(parseRoute(hash).page, 'overview')
  assert.equal(routeHash(parseRoute('#/students/s-1/unknown')), '#/students/s-1')
  const anyaLegacy = normalizeData({ version: 3, groups: [], students: [], tasks: [{ id: 'anya', studentId: 'student', title: 'Ревью', status: 'done', studyStatus: 'done', owner: 'Аня', approvalStatus: 'revision', reviewStatus: 'revision' }] })
  assert.equal(anyaLegacy.tasks[0].reviewStatus, 'none')
  assert.equal(taskColumn(anyaLegacy.tasks[0]), 'done')
  const approvalTask = { ...legacy.tasks[0], id: 'approval', title: 'Резюме', owner: 'Софья', approvalStatus: 'to_send', approvalType: 'Проверка резюме', approvalSentAt: '', approvalComment: '', url: 'https://example.com/resume' }
  const approvalData = { ...legacy, tasks: [approvalTask] }
  assert.ok(needsAnyaApproval(approvalTask))
  let approval = applyApprovalStatus(approvalData, 'approval', 'sent', '2026-10-21T10:00:00.000Z')
  approval = applyApprovalStatus(approval, 'approval', 'reviewing', '2026-10-21T11:00:00.000Z')
  approval = applyApprovalStatus(approval, 'approval', 'revision', '2026-10-21T12:00:00.000Z')
  assert.equal(approval.tasks[0].approvalStatus, 'revision')
  assert.equal(approval.tasks[0].studyStatus, approvalTask.studyStatus)
  assert.equal(approval.tasks[0].reviewStatus, approvalTask.reviewStatus)
  approval = {...approval,tasks:approval.tasks.map(task=>({...task,url:'https://example.com/resume-v2'}))}
  approval = applyApprovalStatus(approval, 'approval', 'sent', '2026-10-22T10:00:00.000Z')
  approval = applyApprovalStatus(approval, 'approval', 'approved', '2026-10-22T11:00:00.000Z')
  assert.equal(approval.tasks[0].approvalStatus, 'approved')
  assert.equal(approval.tasks[0].url, 'https://example.com/resume-v2')
  assert.equal(approval.tasks.length, 1)
  assert.equal(approval.tasks[0].approvalSentAt, '2026-10-22T10:00:00.000Z')
  assert.equal(approval.tasks[0].history.length, 5)
  assert.equal(normalizeData(JSON.parse(JSON.stringify(approval))).tasks[0].approvalStatus, 'approved')
  const recalled = recallApproval(approval, 'approval', '2026-10-22T12:00:00.000Z')
  assert.equal(recalled.tasks.length, 1)
  assert.equal(recalled.tasks[0].approvalStatus, null)
  assert.equal(recalled.tasks[0].studyStatus, approval.tasks[0].studyStatus)
  assert.equal(recalled.tasks[0].reviewStatus, approval.tasks[0].reviewStatus)
  assert.equal(recalled.tasks[0].history.at(-1)?.label, 'Согласование с Аней отозвано')
  assert.equal(needsAnyaApproval(recalled.tasks[0]), false)
  assert.deepEqual(planProgress([]), { done: 0, total: 0, percent: null })
  assert.deepEqual(curriculumProgress([]), { done: 0, total: 0, percent: null })
  const old = legacy.tasks[0]
  const backlog = { ...old, id: 'backlog', status: 'backlog', studyStatus: 'not_started', reviewStatus: 'none' }
  const data = { ...legacy, tasks: [old, backlog], homeworks: [{ id: 'homework', studentId: 'student', title: 'ДЗ', text: 'Исходный текст', items: [{ taskId: old.id, title: old.title, description: old.description, url: '', materials: [], dueAt: '' }], status: 'issued', issuedAt: '2026-10-21T10:00:00.000Z', submittedAt: '', workUrl: '', comment: '', dueAt: '', createdAt: '2026-10-21T09:00:00.000Z' }] }
  assert.deepEqual(planProgress(data.tasks), { done: 0, total: 1, percent: 0 })
  assert.deepEqual(curriculumProgress(data.tasks), { done: 0, total: 2, percent: 0 })
  const submitted = applyHomeworkPatch(data, 'homework', { status: 'submitted', workUrl: 'https://example.com/work', submittedAt: '2026-10-21T11:00:00.000Z' }, '2026-10-21T11:00:00.000Z')
  assert.equal(submitted.tasks[0].reviewStatus, 'pending')
  assert.equal(taskColumn(submitted.tasks[0]), 'progress')
  assert.equal(planProgress(submitted.tasks).percent, 0)
  const revision = applyHomeworkPatch(submitted, 'homework', { status: 'revision', comment: 'Уточнить кейс' }, '2026-10-21T12:00:00.000Z')
  assert.equal(revision.tasks[0].reviewStatus, 'revision')
  const resubmitted = applyHomeworkPatch(revision, 'homework', { status: 'submitted' }, '2026-10-21T13:00:00.000Z')
  const accepted = applyHomeworkPatch(resubmitted, 'homework', { status: 'accepted' }, '2026-10-21T14:00:00.000Z')
  assert.equal(taskColumn(accepted.tasks[0]), 'done')
  assert.deepEqual(planProgress(accepted.tasks), { done: 1, total: 1, percent: 100 })
  assert.deepEqual(curriculumProgress(accepted.tasks), { done: 1, total: 2, percent: 50 })
  assert.equal(accepted.tasks[0].history.length, 4)
  const afterEdit = applyHomeworkPatch(accepted, 'homework', { text: 'Перезаписанный текст', items: [] })
  assert.equal(afterEdit.homeworks[0].text, 'Исходный текст')
  assert.equal(afterEdit.homeworks[0].items.length, 1)
  const reloaded = normalizeData(JSON.parse(JSON.stringify(afterEdit)))
  assert.equal(reloaded.tasks[0].reviewStatus, 'accepted')
  assert.equal(reloaded.homeworks[0].text, 'Исходный текст')
  const archived = archiveTask(afterEdit, old.id, '2026-10-22T15:00:00.000Z')
  assert.equal(archived.tasks.length, 2)
  assert.equal(archived.tasks.find(task=>task.id===old.id)?.archivedAt, '2026-10-22T15:00:00.000Z')
  assert.equal(archived.homeworks[0].items[0].taskId, old.id)
  assert.equal(archived.homeworks[0].items[0].title, old.title)
  assert.equal(studentTasks(archived, 'student').some(task=>task.id===old.id), false)
  assert.equal(normalizeData(JSON.parse(JSON.stringify(archived))).tasks.find(task=>task.id===old.id)?.archivedAt, '2026-10-22T15:00:00.000Z')
  assert.equal(homeworkText('✳️ Домашнее задание', [
    { taskId: '1', title: 'Резюме', description: 'Собрать опыт', url: 'https://example.com/template', materials: [], dueAt: '', priority: 'high' },
    { taskId: '2', title: 'Кейс | UI', description: 'Первая строка\nвторая', url: 'https://app.notion.com/p/private', materials: [], dueAt: '', priority: '' },
  ], ''), [
    '✳️ Домашнее задание', '',
    '| № | Задача | Приоритет |', '|---|---|---|',
    '| 1 | **Резюме:** Собрать опыт https://example.com/template | 🔥 Высокий |',
    '| 2 | **Кейс \\| UI:** Первая строка вторая | — |',
  ].join('\n'))
  // Curators do not set deadlines: dated items and a due date never reach the homework text.
  const datedText = homeworkText('ДЗ', [{ taskId: '3', title: 'Отклики', description: '', url: '', materials: [], dueAt: '2026-12-31', priority: '' }], '2026-12-31')
  assert.ok(!/срок|дедлайн/i.test(datedText))
  const noop = () => {}
  const anyaMarkup = renderToStaticMarkup(React.createElement(AnyaPage, { data: { ...approvalData, tasks: [approvalTask], students: [{ id: 'student', groupId: 'group', name: 'Настя' }], groups: [{ id: 'group', name: 'Группа 1' }] }, onStudent: noop, onTask: noop, onApproval: noop, onRecall: noop, onComment: noop, onType: noop, onMaterial: noop }))
  assert.ok(anyaMarkup.includes('Настя'))
  assert.ok(anyaMarkup.includes('Группа 1'))
  assert.ok(anyaMarkup.includes('Передать Ане'))
  const sentTask = { ...approvalTask, approvalStatus: 'sent', approvalComment: 'Проверь структуру' }
  const anyaData = { ...approvalData, tasks: [sentTask], students: [{ id: 'student', groupId: 'group', name: 'Настя' }], groups: [{ id: 'group', name: 'Группа 1' }] }
  const reviewerMarkup = renderToStaticMarkup(React.createElement(AnyaPage, { data: anyaData, reviewer: true, onStudent: noop, onTask: noop, onApproval: noop }))
  assert.ok(reviewerMarkup.includes('Согласовать'))
  assert.ok(reviewerMarkup.includes('Вернуть на доработку'))
  assert.ok(reviewerMarkup.includes('Проверь структуру'))
  const curatorMarkup = renderToStaticMarkup(React.createElement(AnyaPage, { data: anyaData, onStudent: noop, onTask: noop, onApproval: noop }))
  assert.ok(!curatorMarkup.includes('Согласовать'))
  assert.ok(curatorMarkup.includes('Отозвать'))
  const detailMarkup = renderToStaticMarkup(React.createElement(TaskDetail, { task: submitted.tasks[0], studentName: 'Настя', groupName: 'Группа 1', sectionTitle: 'Часть 1', homeworkTitle: 'ДЗ', onHomework: noop, onStatus: noop, onHandoff: noop, onEdit: noop }))
  assert.ok(detailMarkup.includes('Группа 1 · Настя'))
  assert.ok(detailMarkup.includes('Раздел стратегии: Часть 1'))
  assert.ok(detailMarkup.includes('Статус выполнения изменится после проверки'))
  assert.ok(detailMarkup.includes('Проверить работу · ДЗ'))
  assert.ok(detailMarkup.includes('Редактировать задачу'))
  const formMarkup = renderToStaticMarkup(React.createElement(TaskForm, { draft: old, setDraft: noop, sections: [], existing: true, onSave: noop, onCancel: noop, onDelete: noop }))
  assert.ok(formMarkup.includes('Название задачи'))
  assert.ok(formMarkup.includes('Описание результата'))
  assert.ok(formMarkup.includes('Раздел стратегии'))
  assert.ok(formMarkup.includes('Статус'))
  assert.ok(formMarkup.includes('Комментарии'))
  assert.ok(formMarkup.includes('Материалы'))
  assert.ok(!formMarkup.includes('Срок задачи'))
  const groupMarkup=renderToStaticMarkup(React.createElement(GroupsPage,{data:seeded,view:'groups',onView:noop,filter:'active',onFilter:noop,onOpen:noop,onStudent:noop,onNew:noop,onEdit:noop,onStatus:noop,onDelete:noop}))
  assert.ok(groupMarkup.includes('Что показать'))
  assert.ok(groupMarkup.includes('Группы и ученики'))
  assert.ok(groupMarkup.includes('Новая группа')&&!groupMarkup.includes('Новый ученик'))
  assert.ok(!groupMarkup.includes('roster-section'))
  assert.equal(load(groupMarkup)('.editorial-group-dates').length,seeded.groups.filter(group=>group.status==='active').length)
  const rosterMarkup=renderToStaticMarkup(React.createElement(GroupsPage,{data:seeded,view:'students',onView:noop,filter:'active',onFilter:noop,onOpen:noop,onStudent:noop,onNew:noop,onEdit:noop,onStatus:noop,onDelete:noop,onNewStudent:noop}))
  assert.ok(rosterMarkup.includes('Новый ученик')&&!rosterMarkup.includes('Новая группа'))
  assert.ok(rosterMarkup.includes('roster-section'))
  const unassigned={...seeded,students:[...seeded.students,{...seeded.students[0],id:'student-unassigned',groupId:'',name:'Без группы Тест'}]}
  const unassignedMarkup=renderToStaticMarkup(React.createElement(GroupsPage,{data:unassigned,view:'students',onView:noop,filter:'active',onFilter:noop,onOpen:noop,onStudent:noop,onNew:noop,onEdit:noop,onStatus:noop,onDelete:noop}))
  assert.ok(unassignedMarkup.includes('Без группы: 1'))
  assert.ok(unassignedMarkup.indexOf('Без группы Тест')<unassignedMarkup.indexOf(seeded.students[0].name+'<'),'ученики без группы показываются первыми')
  const section={id:'section',studentId:'student',title:'Часть 1',order:0,createdAt:''}
  const markup = renderToStaticMarkup(React.createElement(StrategyPlan, { student: { id: 'student', name: 'Настя', stage: 'start' }, groupName:'Группа 1', sections: [section], tasks: [{...old,sectionId:'section'}], onOpenTask: noop, onStatus: noop, onAddTask: noop, onAddSection: noop, onRenameSection: noop, onDeleteSection: noop, onMoveTask: noop, onChangeSection: noop, onGenerate: () => '', onUpdateHomework: noop }))
  assert.ok(markup.includes('Часть 1'))
  assert.ok(markup.includes('Индивидуальная стратегия'))
  assert.ok(!markup.includes('Сейчас:'))
  assert.ok(!markup.includes('study-board'))
  assert.ok(markup.includes('Статус задачи: Старое задание'))
  assert.ok(markup.includes('Выбрать для ДЗ'))
  assert.ok(markup.includes('Добавить задачу'))
  assert.ok(!markup.includes('study-quick'))
  const pendingMarkup = renderToStaticMarkup(React.createElement(StrategyPlan, { student: { id: 'student', name: 'Настя', stage: 'start' }, groupName:'Группа 1', sections: [], tasks: [submitted.tasks[0]], onOpenTask: noop, onStatus: noop, onAddTask: noop, onAddSection: noop, onRenameSection: noop, onDeleteSection: noop, onMoveTask: noop, onChangeSection: noop, onGenerate: () => '', onUpdateHomework: noop }))
  assert.ok(pendingMarkup.includes('На проверке'))
  assert.match(pendingMarkup, /role="combobox"[^>]*disabled=""[^>]*class="ui-select-trigger study-status[^"]*"/)
  assert.match(pendingMarkup, /class="ui-select-trigger study-status[^"]*"[^>]*data-status="in_progress"[^>]*>.*?В процессе/)
  const technical = {...old,id:'technical',title:'Untitled',description:'',comments:'',url:'https://example.com/source',materials:['https://example.com/source','Материал без ссылки']}
  const menuAction=React.createElement('button',{type:'button','aria-haspopup':'menu'},'Действия')
  const cardMarkup = renderToStaticMarkup(React.createElement(TaskCard, { task:technical, selected:false, onSelect:noop, onOpen:noop, onStatus:noop, actions:menuAction }))
  assert.ok(!cardMarkup.includes('Untitled'))
  assert.ok(cardMarkup.includes('https://example.com/source'))
  assert.ok(cardMarkup.includes('Открыть материал'))
  assert.ok(cardMarkup.includes('Материал без ссылки'))
  const cardDom=load(cardMarkup)
  assert.equal(cardDom('.task-card > .task-card-check > input[type="checkbox"]').length,1)
  assert.equal(cardDom('.task-card > .task-card-content > button.task-card-open').length,1)
  assert.equal(cardDom('.task-card > .task-card-content .task-card-materials > a[href="https://example.com/source"]').length,1)
  assert.equal(cardDom('.task-card > .task-card-status [role="combobox"]').length,1)
  assert.equal(cardDom('.task-card > .task-card-actions > button[aria-haspopup="menu"]').length,1)
  assert.equal(cardDom('.task-card-open button, .task-card-open a, .task-card-open input, .task-card-open [role="combobox"]').length,0)
  assert.equal(cardDom('button a, a button, label button').length,0)
  const meetingCardMarkup = renderToStaticMarkup(React.createElement(TaskCard, { task:old, onOpen:noop, onStatus:noop }))
  assert.ok(meetingCardMarkup.includes('task-card-no-check'))
  const overviewMarkup = renderToStaticMarkup(React.createElement(PlanOverview, { data:{...seeded,homeworks:[]}, activeGroups:seeded.groups, tasks:[{...old,dueAt:'2020-01-01'}], attention:[], upcoming:[{...old,dueAt:'2020-01-01'}], onGroup:noop, onStudent:noop, onTask:noop, onReview:noop, onNewGroup:noop, onStrategies:noop, onAnya:noop, onHomework:noop }))
  assert.ok(!overviewMarkup.includes('просрочено'))
  assert.ok(!overviewMarkup.includes('Сроки и задачи'))
  assert.ok(overviewMarkup.includes('Мой день'))
  const profileMarkup = renderToStaticMarkup(React.createElement(ProfilePage, { data:{...seeded,meetings:datedRoundTrip.meetings}, student:seeded.students[0], tasks:[{...old,studentId:seeded.students[0].id,studyStatus:'in_progress'}], initialTab:'meetings', navigationKey:0, focusedHomeworkId:null, onTabChange:noop, onBack:noop, onAllGroups:noop, onEdit:noop, onDelete:noop, onNewTask:noop, onEditTask:noop, onStudyStatus:noop, onMove:noop, onAddSection:noop, onRenameSection:noop, onDeleteSection:noop, onChangeSection:noop, onPatch:noop, onAddMeeting:noop, onDeleteMeeting:noop, onCreateHomework:()=>'', onUpdateHomework:noop, onDeleteHomework:noop }))
  assert.ok(profileMarkup.includes('Задачи к встрече'))
  assert.ok(profileMarkup.includes('task-card'))
  const profileDom=load(profileMarkup)
  assert.equal(profileDom('button[role="tab"]').filter((_,element)=>profileDom(element).text().startsWith('Встречи')).length,1)
  assert.ok(profileMarkup.indexOf('Задачи к встрече')<profileMarkup.indexOf('История встреч'))
  assert.ok(profileDom('.meeting-tasks .task-card [role="combobox"]').length>0)
  assert.ok(profileDom('.meeting-list .meeting-date').text().length>0)
  const homeworkMarkup=renderToStaticMarkup(React.createElement(HomeworkCard,{homework:datedRoundTrip.homeworks[0],onUpdate:noop,onTask:noop,taskExists:()=>true,onDelete:noop}))
  assert.ok(homeworkMarkup.includes('выдано'))
  assert.ok(homeworkMarkup.includes('Отправлено'))
  assert.ok(homeworkMarkup.includes('проверено'))
  assert.equal(motionScrollBehavior(true),'auto')
  assert.equal(motionScrollBehavior(false),'smooth')
  assert.equal(safeExternalUrl(' https://example.com/work '),'https://example.com/work')
  assert.equal(safeExternalUrl('http://example.com/work'),'http://example.com/work')
  assert.equal(safeExternalUrl('javascript:alert(1)'),null)
  assert.equal(safeExternalUrl('data:text/html,<script>alert(1)</script>'),null)
  assert.equal(safeExternalUrl('//example.com/work'),null)
  const unsafeTask={...technical,url:'javascript:alert(1)',materials:['data:text/html,unsafe','https://example.com/safe']}
  const unsafeCardDom=load(renderToStaticMarkup(React.createElement(TaskCard,{task:unsafeTask,onOpen:noop,onStatus:noop})))
  assert.equal(unsafeCardDom('a[href^="javascript:"], a[href^="data:"]').length,0)
  assert.equal(unsafeCardDom('a[href="https://example.com/safe"]').length,1)
  const unsafeDetailDom=load(renderToStaticMarkup(React.createElement(TaskDetail,{task:unsafeTask,studentName:'Настя',groupName:'Группа 1',onStatus:noop,onPrepareApproval:noop,onEdit:noop})))
  assert.equal(unsafeDetailDom('a[href^="javascript:"], a[href^="data:"]').length,0)
  const unsafeHomework={...datedRoundTrip.homeworks[0],workUrl:'javascript:alert(1)'}
  const unsafeHomeworkDom=load(renderToStaticMarkup(React.createElement(HomeworkCard,{homework:unsafeHomework,onUpdate:noop,onTask:noop,taskExists:()=>true,onDelete:noop})))
  assert.equal(unsafeHomeworkDom('a[href^="javascript:"], a[href^="data:"]').length,0)
  const knowledgeCss = await readFile(new URL('../src/knowledge.css', import.meta.url), 'utf8')
  assert.match(knowledgeCss, /\.knowledge-article ul[^\n]*list-style: disc outside/)
  assert.match(knowledgeCss, /\.knowledge-article ol[^\n]*list-style: decimal outside/)
  const systemDialogSources = await Promise.all([
    'App.tsx','StrategyPlan.tsx','TaskForm.tsx','ProfilePage.tsx','KnowledgePage.tsx','Dialogs.tsx',
  ].map(file=>readFile(new URL(`../src/${file}`, import.meta.url),'utf8')))
  assert.equal(systemDialogSources.some(source=>/(?:window\.)?(?:alert|confirm|prompt)\s*\(/.test(source)),false)
  const flowSource = await readFile(new URL('../src/FlowBackground.tsx', import.meta.url),'utf8')
  assert.ok(!/\b(?:from|import\()\s*['"]three['"]/.test(flowSource))
  assert.match(flowSource,/webglcontextlost/)
  assert.match(flowSource,/webglcontextrestored/)
  assert.match(flowSource,/IntersectionObserver/)
  assert.match(flowSource,/ResizeObserver/)
  assert.match(flowSource,/1000\/30/)
  assert.match(flowSource,/1_200_000/)
  assert.match(flowSource,/Math\.min\(devicePixelRatio\|\|1,1\.5/)
  assert.match(flowSource,/visibilityState==='visible'/)
  assert.match(flowSource,/prefers-reduced-motion/)
  // Regression: straight alpha rendered an opaque white band in Chrome on some Windows GPUs.
  assert.match(flowSource,/premultipliedAlpha:true/)
  assert.match(flowSource,/outColor=vec4\(blue\*alpha,alpha\)/)
  assert.doesNotMatch(flowSource,/outColor=vec4\([^;]+,1\.\);/)
  const flowCss = await readFile(new URL('../src/flow-background.css', import.meta.url),'utf8')
  assert.doesNotMatch(flowCss,/#f7fbff|rgba\(255,255,255/)
  assert.match(flowCss,/@media \(prefers-reduced-motion:reduce\)/)
  const visionCss = await readFile(new URL('../src/vision-ui.css', import.meta.url),'utf8')
  assert.match(visionCss,/--ui-bg:\s*#f4f5fa/)
  assert.match(visionCss,/\.app-shell\s*\{[^}]*background:\s*var\(--ui-bg\)/s)
  const dateField = await server.ssrLoadModule('/src/dateInput.ts')
  assert.equal(dateField.maskDateInput('2601202'), '26.01.202')
  assert.equal(dateField.maskDateInput('26.01.20256'), '26.01.2025')
  assert.equal(dateField.displayToIso('26.01.2026'), '2026-01-26')
  assert.equal(dateField.displayToIso('31.02.2026'), null)
  assert.equal(dateField.displayToIso('26.01.202'), null)
  assert.equal(dateField.isoToDisplay('2027-04-30T00:00:00Z'), '30.04.2027')
  console.log('Workflow verification passed: migration, plan progress, homework review, Anya approval cycle, immutable homework, Telegram text, UI render.')
} finally {
  await server.close()
}
