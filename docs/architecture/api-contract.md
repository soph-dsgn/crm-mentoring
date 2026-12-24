# Предварительный REST API

Контракт разделяет уже реализованные системные, auth и user-management маршруты и будущий
бизнес-API. Реализованные маршруты отмечены явно.

## Общие правила

- бизнес API размещается под `/api/v1`;
- JSON использует `snake_case`, даты — `YYYY-MM-DD`, timestamps — ISO 8601 UTC;
- списки имеют cursor pagination и стабильную сортировку;
- ошибки: `{"error":{"code":"...","message":"...","details":{}}}`;
- создание возвращает `201`, удаление обычно — `204`, optimistic conflict — `409`;
- lifecycle-команды групп и профилей возвращают `200` с обновлённым ресурсом и новой `version`,
  чтобы следующий условный запрос не требовал дополнительного чтения;
- изменяемые сущности получают `updated_at`; клиент передаёт ожидаемую версию/ETag для защиты от тихой перезаписи;
- OpenAPI генерируется FastAPI, но является результатом типизированных схем, а не заменой согласованного поведения.

## System и auth

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/health` | legacy alias liveness, реализован |
| GET | `/health/live` | liveness без обращения к БД, реализован |
| GET | `/health/ready` | readiness с лёгким `SELECT 1`, `503` при недоступной БД |
| POST | `/api/v1/auth/login` | создать серверную сессию, реализован |
| POST | `/api/v1/auth/logout` | отозвать текущую сессию, реализован |
| GET | `/api/v1/auth/me` | текущий пользователь, реализован |
| PATCH | `/api/v1/auth/me` | своё имя `display_name` и фото `photo` (data URL JPEG/PNG/WebP до 300 КБ, пустая строка удаляет), день рождения `birth_date` (`null` очищает) и `preferences`: `effects`, `greeting`, `weekly_summary`, `focus` (`{day, task_ids}`, до 3 задач). Настройки объединяются с сохранёнными |
| GET | `/api/v1/me/weekly-summary` | итоги прошлой календарной недели текущего куратора по журналу аудита: `tasks_done`, `homeworks_accepted`, `stages_passed`, `offers` |
| GET | `/api/v1/me/thanks` | сколько раз владелец сказал «Спасибо» текущему куратору; ученикам `403` |
| POST | `/api/v1/auth/change-password` | смена пароля: минимум 8 символов, цифра и спецсимвол. Отзывает все сессии пользователя и выдаёт новую текущему браузеру, возвращает `CurrentUser` |

Endpoint readiness с проверкой БД следует добавить отдельно (`/ready`), чтобы liveness не зависел от временной ошибки БД.

## User Management

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/v1/admin/curators` | owner создаёт аккаунт куратора и однократно получает временный пароль |
| GET | `/api/v1/admin/curators` | admin получает безопасный список кураторов; `birthday` — только день и месяц (`MM-DD`), без года |
| GET | `/api/v1/admin/curators/{user_id}` | owner получает безопасные данные аккаунта куратора |
| POST | `/api/v1/admin/curators/{user_id}/deactivate` | owner деактивирует куратора без назначенных групп |
| POST | `/api/v1/admin/curators/{user_id}/offboard` | owner атомарно переносит группы и деактивирует куратора |
| POST | `/api/v1/admin/curators/{user_id}/transfer-ownership` | owner передаёт полномочия активному admin |
| POST | `/api/v1/admin/students/{student_id}/account` | owner или назначенный куратор привязывает student-аккаунт |
| GET | `/api/v1/admin/students/{student_id}/account` | owner или назначенный куратор читает безопасные данные аккаунта |
| POST | `/api/v1/admin/students/{student_id}/deactivate-account` | деактивировать аккаунт без удаления профиля ученицы |
| POST | `/api/v1/admin/students/{student_id}/reactivate-account` | снова открыть доступ ученице с новым временным паролем |
| POST | `/api/v1/admin/users/{user_id}/reset-password` | разрешённый admin сбрасывает пароль и отзывает сессии |
| POST | `/api/v1/admin/groups/{group_id}/reassign-curator` | owner назначает активного admin куратором группы |

Все изменяющие маршруты требуют authentication, same-origin и CSRF checks. Временный пароль
возвращается только после успешного commit. Обычные GET-ответы не содержат password hash,
session/CSRF tokens и временные пароли. Чужой `student_id`/`user_id` маскируется через `404`;
недостаток полномочий на доступный объект возвращает `403`; конфликты состояния — `409`.

## Groups и students CRUD

| Метод | Путь | Назначение |
|---|---|---|
| GET/POST | `/api/v1/groups` | видимые группы с cursor pagination / создать с self-assignment (`201`) |
| GET/PATCH | `/api/v1/groups/{group_id}` | карточка / conditional update по `expected_version` |
| POST | `/api/v1/groups/{group_id}/archive` | архивировать, сохранив `status_before_archive` (`200`) |
| POST | `/api/v1/groups/{group_id}/restore` | восстановить предыдущий lifecycle status (`200`) |
| GET/POST | `/api/v1/groups/{group_id}/students` | admin-состав / создать профиль без аккаунта (`201`) |
| GET/PATCH | `/api/v1/students/{student_id}` | профиль; student читает только себя, PATCH только admin |
| POST | `/api/v1/students/{student_id}/archive` | архивировать профиль без деактивации аккаунта (`200`) |
| POST | `/api/v1/students/{student_id}/restore` | восстановить профиль (`200`) |
| GET | `/api/v1/team/offers` | офферы всей команды только числами (`total`, `last_30_days`), без имён учеников; только admin |
| GET/POST | `/api/v1/students/{id}/meetings` | история / создать встречу (`201`) |
| GET/PATCH | `/api/v1/meetings/{id}` | прочитать / изменить встречу по `expected_version` |
| POST | `/api/v1/meetings/{id}/archive` | архивировать встречу без удаления |
| POST | `/api/v1/meetings/{id}/restore` | восстановить встречу |

Все реализованные изменяющие маршруты требуют cookie-сессию, same-origin и CSRF checks. Create и
Update schemas запрещают лишние поля; `curator_id`, `group_id`, `user_id`, роли и security fields
нельзя назначить через payload. PATCH не стирает отсутствующие поля, а JSON `links` объединяет
переданные ключи с существующими. Списки сортируются по стабильному `id` и используют непрозрачный
cursor. Групповой список учениц доступен только admin; student использует собственный
`GET /students/{student_id}`. В student-ответах скрыты личные заметки и внутренний curator ID.

Ученик может существовать без группы. `POST /api/v1/students` создаёт профиль без группы (с базовыми этапами стратегии и `created_by_user_id` автора), `GET /api/v1/students/unassigned` возвращает профили без группы (только admin). Профиль без группы изменяют его автор и владелец; распределение в группу — тот же `POST /api/v1/students/{id}/transfer`, исходной группы у него нет. `GroupSummary.curator_name` — отображаемое имя куратора группы.

Перенос ученика выполняется `POST /api/v1/students/{id}/transfer` с `target_group_id` и `expected_version`. Обе группы должны быть вне архива. У куратора должны быть права на обе группы. Владелец может выполнить межкураторский перенос. Меняется связь существующего профиля с группой, версия профиля и аудит. В частичном PATCH профиля отдельную ссылку удаляет значение `null` внутри объекта `links`.

## Рабочая область куратора

`GET /api/v1/workspace/students?cursor=&limit=` (limit ≤ 100) — страница учеников с их стратегией, разделами, задачами (включая архивные), согласованиями, встречами и ДЗ (включая архивные) в тех же схемах, что и одиночные чтения. Доступно владельцу и кураторам; ученикам — 403. Клиент загружает рабочую область этим запросом вместо отдельных запросов на каждого ученика и при ошибке возвращается к одиночным чтениям.

## Уведомления

`GET /api/v1/notifications`, `GET /api/v1/notifications/unread-count`, `POST /api/v1/notifications/read` — только свои уведомления; ученикам 403. Уведомления создаются в транзакции события. Подробности — `docs/features/notifications.md`.

## Файлы ученика

`GET`/`POST /api/v1/students/{id}/files` (загрузка — сырые байты, `filename`, `kind`, `tag` в query), `GET /api/v1/student-files/{id}/content`, `DELETE /api/v1/student-files/{id}`. Читают все, кто читает профиль; меняют те, кто может менять ученика. До 10 МБ и 30 файлов на ученика, формат проверяется по сигнатуре. Подробности — `docs/features/student-files.md`.

## Задачи для Ани

Свободные задачи для владельца: `GET`/`POST /api/v1/owner-requests`, `GET`/`PATCH /api/v1/owner-requests/{id}`, `POST /api/v1/owner-requests/{id}/transition`, `GET /api/v1/owner-requests/{id}/activity`, `POST /api/v1/owner-requests/{id}/comments`. Куратор видит только свои задачи, владелец — все. Статусы `new → in_progress → done | declined` меняет только владелец, автор может `canceled` и вернуть в `new`. Тред активности append-only. Реакции на комментарии: `POST /api/v1/owner-requests/{id}/activity/{activity_id}/reactions` с `emoji` из `👍`, `❤️`, `🔥` — повторное нажатие снимает реакцию; комментарии в `activity` приходят с `reactions: [{emoji, count, mine}]`. `POST /api/v1/owner-requests/{id}/thanks` — «Спасибо» владельца автору задачи (`204`), одно уведомление `thanks` на задачу. Подробности — `docs/features/owner-requests.md` и `docs/features/delight.md`.

## Strategies и homeworks

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/v1/students/{id}/strategy` | единственная стратегия ученика |
| POST | `/api/v1/students/{id}/strategy` | создать стратегию ученика |
| POST | `/api/v1/students/{id}/strategy-import/preview` | тело `application/pdf` (до 10 МБ, до 80 страниц) — разбор PDF-экспорта Notion без записи: разделы, задачи со статусами, Точка А/Б, Telegram, предупреждения |
| POST | `/api/v1/students/{id}/strategy-import` | записать подтверждённый черновик в стратегию без задач: разделы Notion раскладываются по этапам (`title` — этап, `source_title` — исходный раздел), пустые этапы заполняются; `expected_version` профиля, `409 strategy_not_empty`, если задачи уже есть |
| GET | `/api/v1/strategy-templates` | общие шаблоны стратегий (только кураторы и владелец): название, автор, разделы с задачами, число задач |
| POST | `/api/v1/strategies/{id}/templates` | `{name}` — сохранить разделы и живые задачи стратегии (название, описание, период, материалы, приоритет; без статусов) как шаблон; `422 strategy_empty`, если задач нет |
| DELETE | `/api/v1/strategy-templates/{id}` | удалить шаблон — только автор или владелец, иначе `403` |
| POST | `/api/v1/students/{id}/strategy-template` | `{template_id}` или `{source_student_id}` — заполнить стратегию без задач из шаблона или из стратегии другого доступного ученика (чужой ученик — `404`); задачи создаются «Не начато», одноимённые разделы переиспользуются; `409 strategy_not_empty` |
| GET/POST | `/api/v1/strategies/{id}/sections` | список / добавить раздел |
| POST | `/api/v1/strategies/{id}/sections/reorder` | атомарно изменить порядок всех разделов |
| PATCH | `/api/v1/strategy-sections/{id}` | переименовать раздел по `expected_version` |
| POST | `/api/v1/strategy-sections/{id}/remove` | удалить пустой раздел по `expected_version`, ответ 204 |
| POST | `/api/v1/strategy-tasks/{id}/move` | переместить задачу по `expected_version` и `target_section_id` внутри стратегии |
| GET/POST | `/api/v1/strategy-sections/{id}/tasks` | список / добавить задачу |
| POST | `/api/v1/strategy-sections/{id}/tasks/reorder` | атомарно изменить порядок всех задач раздела |
| GET/PATCH | `/api/v1/strategy-tasks/{id}` | читать / редактировать задачу |
| POST | `/api/v1/strategy-tasks/{id}/study-status` | валидируемый переход статуса выполнения |
| POST | `/api/v1/strategy-tasks/{id}/archive` | архивировать задачу без удаления |
| POST | `/api/v1/strategy-tasks/{id}/restore` | восстановить архивную задачу |
| POST | `/api/v1/strategy-tasks/{id}/delete` | удалить навсегда только архивную задачу, не входящую в ДЗ (`409 task_not_archived`, `409 task_in_homework`) |
| GET | `/api/v1/strategy-tasks/{id}/history` | append-only история задачи |
| GET | `/api/v1/strategies/{id}/approvals` | постраничный список согласований для кураторов |
| GET/POST | `/api/v1/strategy-tasks/{id}/approval` | прочитать / создать внутреннее согласование с Аней |
| POST | `/api/v1/strategy-tasks/{id}/approval/transition` | валидируемая команда согласования |
| GET/POST | `/api/v1/strategies/{id}/homeworks` | история / черновик из выбранных задач |
| GET/PATCH | `/api/v1/homeworks/{id}` | карточка / допустимые поля текущего состояния |
| POST | `/api/v1/homeworks/{id}/transitions` | issue, submit, return, accept |
| GET | `/api/v1/homeworks/{id}/history` | append-only история lifecycle |
| POST | `/api/v1/homeworks/{id}/archive` | архивировать без удаления снимков и истории |
| POST | `/api/v1/homeworks/{id}/restore` | восстановить домашнее задание |

Статус выполнения и согласование с Аней меняются отдельными командами, а не произвольным PATCH.
Они имеют независимые lifecycle и версии. `period_text` остаётся пояснительным текстом и не
участвует в расчёте дедлайна. История хранит тип события, actor и безопасные технические детали,
но не дублирует полные тексты комментариев. Student читает только собственные встречи и ДЗ,
может отметить работу в процессе и отправить её; выдача, возврат и принятие доступны только
назначенному admin или owner. Только принятие завершает связанные задачи.

Перемещение сохраняет идентичность и снимки задачи, добавляет запись в историю и запрещено во время проверки ДЗ. Архивные задачи и соответствия исходного импорта удерживают раздел от удаления. Поле `blocker` доступно в контрактах создания и изменения задачи.

## Knowledge Base

| Метод | Путь | Назначение |
|---|---|---|
| GET/POST | `/api/v1/knowledge/documents` | cursor-список с фильтрами и поиском / создать общий материал |
| GET/PATCH | `/api/v1/knowledge/documents/{id}` | прочитать / изменить по `expected_version` |
| POST | `/api/v1/knowledge/documents/{id}/archive` | архивировать без физического удаления |
| POST | `/api/v1/knowledge/documents/{id}/restore` | восстановить архивный материал |
| POST | `/api/v1/knowledge/documents/{id}/favorite` | идемпотентно добавить в личное избранное |
| POST | `/api/v1/knowledge/documents/{id}/unfavorite` | идемпотентно убрать из личного избранного |
| GET | `/api/v1/knowledge/library-state` | серверный `pending|active` cutover state |
| POST | `/api/v1/knowledge/imports/validate` | validate-only preview KnowledgeData v1 или разобранных документов |
| POST | `/api/v1/knowledge/imports` | подтверждённый атомарный import/cutover |
| GET | `/api/v1/knowledge/export` | owner-only logical Knowledge JSON backup |

Knowledge Base доступна только active admin; student не получает ни список, ни отдельный документ.
Общий документ и персональное избранное хранятся раздельно, поэтому favorite mutation не меняет
`KnowledgeDocument.version`. HTML очищается строгим server allowlist, а `plain_text` и поисковое
представление формируются сервером. Все mutations требуют cookie-session, CSRF и same-origin.
Request body ограничен 1 MiB, содержимое одного документа — 500 000 символов. Устаревший
`expected_version` возвращает `409 version_conflict`. File import, KnowledgeData migration,
frontend API integration в этот контракт не входит.

До initial cutover библиотека имеет server-state `pending`, и обычный document API возвращает
`409 knowledge_library_pending`. Initial validate/import доступен только owner; успешный import
атомарно создаёт документы, favorites, import run/mappings и переводит state в `active`. После
активации любой active admin может выполнять `additional` import. Validate никогда не пишет данные.
Confirmation checksum связывает source, mode, resolutions, actor и фактический preview targets/
versions; изменение source или server state требует новой проверки. Повтор подтверждённого request
checksum возвращает исходный result без дублей. Parsed DOCX/HTML/Markdown означает уже разобранный
клиентом HTML с указанием исходного формата; binary upload не поддерживается. Import всегда повторно
применяет server sanitizer. Конфликты по source mapping или title требуют `skip`, `create_copy` либо
versioned `overwrite`. Logical export включает documents, favorites, state и import provenance;
это не operational PostgreSQL backup. Полный import request ограничен 5 MiB.

## Импорт, экспорт и файлы

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/v1/imports/legacy/validate` | проверить JSON без записи, вернуть counts/conflicts |
| POST | `/api/v1/imports/legacy` | идемпотентный подтверждённый импорт |
| GET | `/api/v1/exports/backup` | полный переносимый JSON-бэкап |
| POST | `/api/v1/files` | будущая загрузка с лимитами MIME/размера |
| GET | `/api/v1/files/{id}` | авторизованная выдача файла |

Загрузку файлов и submission API проектируем, но не реализуем в текущем этапе. Исходные PDF должны импортироваться административным job/CLI с отчётом, а не публичным пользовательским endpoint.

Legacy endpoints доступны только active owner. Запрос import содержит `source` (сырой AppData),
`curator_assignments`, а подтверждённый import дополнительно — `confirm=true` и checksum из
validate-only ответа. Validate-only не создаёт audit/import records. Повтор checksum возвращает
результат исходного `ImportRun`, а конфликт с существующими business records блокирует импорт.
Размер request ограничен 5 MiB. Backup version 1 исключает auth secrets и требует отдельного
экспорта IndexedDB knowledge.

