# Developer logins

Test contractors only. Tap **I am a contractor**, then type the username and PIN, or tap the name in the list.

**PIN for everyone: `0000`**

| Username | Name | Trade |
|---|---|---|
| `marcus` | Marcus Chen | Plumbing |
| `carlos` | Carlos Ramirez | Plumbing |
| `leo` | Leo Gallagher | Plumbing |
| `elena` | Elena Morales | HVAC |
| `priya` | Priya Nair | HVAC |
| `samir` | Samir Haddad | HVAC |
| `devon` | Devon Brooks | Electrical |
| `hannah` | Hannah Kim | Electrical |
| `andre` | Andre Washington | Electrical |

- You can also type the full email (`leo@sitesight.app`) as the username.
- Firebase requires passwords of at least 6 characters, so `0000` is an in-app PIN. The app signs in to the real Firebase account `<username>@sitesight.app` with its stored password, `SiteSight2026!`.
- **Customers:** Google sign-in only. Use your own Google account.
- **Real contractors:** **Continue with Google**. A first-time contractor sets up their own profile (business name and trade), and it shows up in the customer directory.
- **Local test builds** (no Firebase project configured): the customer screen also lists `alex` and `maya` for offline testing. Live builds never show them.

The single source of truth is `tools/dev-accounts.json`. The web, Android and iOS lists are checked against it.
