# frenme plugins

Plugins for [bb](https://getbb.app). The app updates from the official release. These plugins stay installed beside it.

```sh
bb marketplace add git:https://github.com/frenme/bb-plugins.git@main
bb plugin enable account-pool
bb plugin install subscriptions@frenme
bb plugin install add-to-chat@frenme
bb plugin install fork@frenme
bb plugin install voice-call@frenme
bb plugin install editor-plus@frenme
```

Subscriptions is a Settings page. It adds, removes, and manages the Claude and Codex subscriptions stored by Account Pooler.

Add to chat binds Command-L to the Add to chat button on a selection in a file open on the right.

Fork adds a Fork button on assistant replies, and a Fork action in the thread menu that forks from the last reply.

Voice call adds a Call button to the thread header. It recognizes your speech with Parakeet Ultra and reads replies with a macOS voice, all on this Mac.

Editor Plus is bb's File Editor with Cmd+D to duplicate a line, Cmd+L to add the selection to the chat, and a git blame on the cursor line. It also opens Markdown and HTML. Pick it in Settings → Files → File openers.

## Themes

`themes/vscode` is a bb theme with the code colors of VS Code Default Dark and Light Modern. Copy the folder to `~/.bb/theme/vscode`, then run `bb theme set vscode`.

## License

MIT, see [LICENSE](LICENSE).
