# Apps that share a data space

A data space holds an app's database, users, files and backend. Apps in one workspace can share one, so a web app and its mobile app read the same rows and sign in the same accounts. Its id is the id of the app that created it. It can be another id than the app's own: `blink status` in the app's folder says which one its code needs.

**A second app on the data you have**, in a folder of its own, with a starter and the right `.env`:

```bash
mkdir ../staff && cd ../staff
blink init --name "Acme staff" --share <project_id> --template web --yes
```

It becomes a project with its own preview and address, and changes nothing in the first one. Leave out `blink db exec schema.sql`: the tables are there. An app that is a project already joins with `blink data-space use <project_id>`, in its own folder.

- In the shared app's client (`createClient`, `EXPO_PUBLIC_BLINK_PROJECT_ID`), use the **data space's id and publishable key**, not the app's own. The app's own id reaches its own, empty data.
- `blink db`, the `blink_db_*`, `blink_storage_*`, `blink_rag_*` and `blink_realtime_*` tools take the app's id and resolve its data space. Direct calls to core.blink.new must use the data space id.
- Read the existing tables first (`blink_db_schema`) and never recreate them. Keep schema changes additive: add tables and columns, never drop, rename or change a column's type, because the other apps read them too.
- `blink data-space list` (`blink_data_space_list`) shows the data spaces in the workspace and the apps using each; `blink data-space use <app>` (`blink_data_space_connect`) connects an app. `create`, `rename` and `delete` work on a data space itself, and one made with `create` needs no app.
