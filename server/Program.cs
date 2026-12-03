using System;
using System.Collections;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web;
using System.Web.Script.Serialization;

namespace EmpregaMap.Server
{
    public class SimpleHttpRequest
    {
        public string HttpMethod;
        public string AbsolutePath;
        public NameValueCollection QueryString = new NameValueCollection();
        public Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        public string Body = "";

        public string Header(string name)
        {
            string val;
            return Headers.TryGetValue(name, out val) ? val : "";
        }
    }

    public class SimpleHttpResponse
    {
        public int StatusCode = 200;
        public string ContentType = "text/plain; charset=utf-8";
        public Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        private NetworkStream _stream;
        private bool _sent = false;

        public SimpleHttpResponse(NetworkStream stream)
        {
            _stream = stream;
        }

        public void WriteBytes(byte[] body)
        {
            if (_sent) return;
            _sent = true;
            string reason = StatusCode == 200 ? "OK" : (StatusCode == 201 ? "Created" : (StatusCode == 204 ? "No Content" : (StatusCode == 400 ? "Bad Request" : (StatusCode == 401 ? "Unauthorized" : (StatusCode == 403 ? "Forbidden" : (StatusCode == 404 ? "Not Found" : (StatusCode == 409 ? "Conflict" : "Error")))))));
            StringBuilder sb = new StringBuilder();
            sb.AppendFormat("HTTP/1.1 {0} {1}\r\n", StatusCode, reason);
            if (!string.IsNullOrEmpty(ContentType)) sb.AppendFormat("Content-Type: {0}\r\n", ContentType);
            sb.AppendFormat("Content-Length: {0}\r\n", body != null ? body.Length : 0);
            sb.Append("Connection: close\r\n");
            foreach (KeyValuePair<string, string> kv in Headers)
            {
                sb.AppendFormat("{0}: {1}\r\n", kv.Key, kv.Value);
            }
            sb.Append("\r\n");
            byte[] headBytes = Encoding.ASCII.GetBytes(sb.ToString());
            _stream.Write(headBytes, 0, headBytes.Length);
            if (body != null && body.Length > 0) _stream.Write(body, 0, body.Length);
            _stream.Flush();
        }

        public void Close()
        {
            if (!_sent) WriteBytes(new byte[0]);
        }
    }

    public class Program
    {
        public static string BaseDirOverride = null;
        private static volatile bool _running = true;
        private static TcpListener _listenerV4;
        private static TcpListener _listenerV6;
        private static string _baseDir;
        private static string _publicDir;
        private static string _dataPath;
        private static readonly object _dbLock = new object();
        private static readonly byte[] _hmacSecret = Encoding.UTF8.GetBytes("EmpregaMap_LGPD_2026_Secure_HMAC_Key_!9f8a7b6c");
        private static Dictionary<string, object> _db;
        private static Dictionary<string, string> _dotEnv = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        private static readonly Dictionary<string, byte[]> _tileCache = new Dictionary<string, byte[]>();
        private static readonly object _tileLock = new object();

        private class TimeoutWebClient : WebClient
        {
            private readonly int _timeoutMs;
            public TimeoutWebClient(int timeoutMs) { _timeoutMs = timeoutMs; }
            protected override WebRequest GetWebRequest(Uri address)
            {
                WebRequest req = base.GetWebRequest(address);
                if (req != null) req.Timeout = _timeoutMs;
                return req;
            }
        }

        public static void Main(string[] args)
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | SecurityProtocolType.Tls11 | SecurityProtocolType.Tls;
            ServicePointManager.DefaultConnectionLimit = 64;
            ServicePointManager.Expect100Continue = false;
            ThreadPool.SetMinThreads(32, 32);

            int port = 3000;
            if (args.Length > 0)
            {
                int parsed;
                if (int.TryParse(args[0], out parsed) && parsed > 0) port = parsed;
            }

            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            _baseDir = !string.IsNullOrEmpty(BaseDirOverride)
                ? BaseDirOverride
                : Path.GetFullPath(Path.Combine(exeDir, ".."));
            if (!Directory.Exists(Path.Combine(_baseDir, "public")))
            {
                _baseDir = Directory.GetCurrentDirectory();
            }
            _publicDir = Path.Combine(_baseDir, "public");
            string dataDir = Path.Combine(_baseDir, "data");
            if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir);
            _dataPath = Path.Combine(dataDir, "db.json");

            LoadDotEnv();
            LoadOrSeedDatabase();
            ThreadPool.QueueUserWorkItem(delegate(object st) { SyncSupabaseOnStartup(); });

            _running = true;
            _listenerV4 = new TcpListener(IPAddress.Loopback, port);
            _listenerV4.Start();

            _listenerV6 = null;
            try
            {
                _listenerV6 = new TcpListener(IPAddress.IPv6Loopback, port);
                _listenerV6.Start();
            }
            catch { }

            string url = string.Format("http://localhost:{0}/", port);
            Console.WriteLine("=================================================");
            Console.WriteLine(" EmpregaMap Full-Stack Server iniciado");
            Console.WriteLine(" URL: " + url);
            Console.WriteLine(" Public: " + _publicDir);
            Console.WriteLine(" Database: " + _dataPath);
            Console.WriteLine("=================================================");

            if (_listenerV6 != null)
            {
                Thread t6 = new Thread(delegate() { AcceptLoop(_listenerV6); });
                t6.IsBackground = true;
                t6.Start();
            }

            AcceptLoop(_listenerV4);
        }

        public static void StartBackground(int port)
        {
            Thread t = new Thread(delegate()
            {
                try
                {
                    Main(new string[] { port.ToString() });
                }
                catch (Exception ex)
                {
                    Console.WriteLine("Server background error: " + ex.ToString());
                }
            });
            t.IsBackground = true;
            t.Start();
        }

        public static void StopServer()
        {
            _running = false;
            try { if (_listenerV4 != null) _listenerV4.Stop(); } catch { }
            try { if (_listenerV6 != null) _listenerV6.Stop(); } catch { }
        }

        private static void AcceptLoop(TcpListener listener)
        {
            while (_running)
            {
                try
                {
                    TcpClient client = listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(delegate(object state)
                    {
                        HandleClient((TcpClient)state);
                    }, client);
                }
                catch (Exception ex)
                {
                    if (_running) Console.WriteLine("Listener error: " + ex.Message);
                }
            }
        }

        private static void HandleClient(TcpClient client)
        {
            using (client)
            {
                client.NoDelay = true;
                client.ReceiveTimeout = 8000;
                client.SendTimeout = 10000;
                try
                {
                    NetworkStream stream = client.GetStream();
                    SimpleHttpRequest req = ParseHttpRequest(stream);
                    if (req == null) return;
                    SimpleHttpResponse res = new SimpleHttpResponse(stream);
                    HandleRequest(req, res);
                }
                catch (IOException) { }
                catch (SocketException) { }
                catch (Exception ex)
                {
                    Console.WriteLine("Client error: " + ex.Message);
                }
            }
        }

        private static SimpleHttpRequest ParseHttpRequest(NetworkStream stream)
        {
            MemoryStream headerBuf = new MemoryStream();
            int prev3 = 0, prev2 = 0, prev1 = 0, cur = 0;
            bool foundEnd = false;
            while (headerBuf.Length < 65536)
            {
                int b = stream.ReadByte();
                if (b == -1) break;
                headerBuf.WriteByte((byte)b);
                prev3 = prev2; prev2 = prev1; prev1 = cur; cur = b;
                if (prev3 == 13 && prev2 == 10 && prev1 == 13 && cur == 10)
                {
                    foundEnd = true;
                    break;
                }
            }
            if (!foundEnd || headerBuf.Length == 0) return null;

            string rawHeader = Encoding.ASCII.GetString(headerBuf.ToArray());
            string[] lines = rawHeader.Split(new string[] { "\r\n" }, StringSplitOptions.None);
            if (lines.Length == 0) return null;
            string[] reqLine = lines[0].Split(' ');
            if (reqLine.Length < 2) return null;

            SimpleHttpRequest req = new SimpleHttpRequest();
            req.HttpMethod = reqLine[0].ToUpperInvariant();
            string rawUrl = reqLine[1];
            int qIdx = rawUrl.IndexOf('?');
            if (qIdx >= 0)
            {
                req.AbsolutePath = rawUrl.Substring(0, qIdx);
                req.QueryString = HttpUtility.ParseQueryString(rawUrl.Substring(qIdx + 1));
            }
            else
            {
                req.AbsolutePath = rawUrl;
            }

            for (int i = 1; i < lines.Length; i++)
            {
                if (string.IsNullOrEmpty(lines[i])) break;
                int colon = lines[i].IndexOf(':');
                if (colon > 0)
                {
                    string k = lines[i].Substring(0, colon).Trim();
                    string v = lines[i].Substring(colon + 1).Trim();
                    req.Headers[k] = v;
                }
            }

            int contentLen = 0;
            int.TryParse(req.Header("Content-Length"), out contentLen);
            if (contentLen > 0 && contentLen < 20 * 1024 * 1024)
            {
                byte[] bodyBytes = new byte[contentLen];
                int readTotal = 0;
                while (readTotal < contentLen)
                {
                    int n = stream.Read(bodyBytes, readTotal, contentLen - readTotal);
                    if (n <= 0) break;
                    readTotal += n;
                }
                req.Body = Encoding.UTF8.GetString(bodyBytes, 0, readTotal);
            }

            return req;
        }

        private static JavaScriptSerializer CreateSerializer()
        {
            JavaScriptSerializer js = new JavaScriptSerializer();
            js.MaxJsonLength = 50 * 1024 * 1024;
            return js;
        }

        private static void HandleRequest(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            try
            {
                res.Headers["X-Content-Type-Options"] = "nosniff";
                res.Headers["Access-Control-Allow-Origin"] = "*";
                res.Headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS";
                res.Headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Gemini-Key";

                if (req.HttpMethod == "OPTIONS")
                {
                    res.StatusCode = 204;
                    res.Close();
                    return;
                }

                string path = req.AbsolutePath;
                if (path.StartsWith("/api/"))
                {
                    RouteApi(req, res, path);
                }
                else
                {
                    ServeStatic(req, res, path);
                }
            }
            catch (IOException) { }
            catch (SocketException) { }
            catch (Exception ex)
            {
                Console.WriteLine("Request error: " + ex.ToString());
                try
                {
                    SendJson(res, 500, Dict("error", "Erro interno do servidor", "detail", ex.Message));
                }
                catch { }
            }
        }

        private static void ServeStatic(SimpleHttpRequest req, SimpleHttpResponse res, string path)
        {
            if (path == "/" || string.IsNullOrEmpty(path)) path = "/index.html";
            string rel = path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            string fullPath = Path.GetFullPath(Path.Combine(_publicDir, rel));

            if (!fullPath.StartsWith(_publicDir, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
            {
                fullPath = Path.Combine(_publicDir, "index.html");
            }

            if (!File.Exists(fullPath))
            {
                res.StatusCode = 404;
                res.WriteBytes(Encoding.UTF8.GetBytes("404 Not Found"));
                return;
            }

            string ext = Path.GetExtension(fullPath).ToLowerInvariant();
            string contentType = "application/octet-stream";
            if (ext == ".html") contentType = "text/html; charset=utf-8";
            else if (ext == ".css") contentType = "text/css; charset=utf-8";
            else if (ext == ".js") contentType = "application/javascript; charset=utf-8";
            else if (ext == ".json") contentType = "application/json; charset=utf-8";
            else if (ext == ".svg") contentType = "image/svg+xml";
            else if (ext == ".png") contentType = "image/png";
            else if (ext == ".ico") contentType = "image/x-icon";

            byte[] bytes = File.ReadAllBytes(fullPath);
            res.ContentType = contentType;
            res.StatusCode = 200;
            res.WriteBytes(bytes);
        }

        private static void RouteApi(SimpleHttpRequest req, SimpleHttpResponse res, string path)
        {
            string method = req.HttpMethod.ToUpperInvariant();

            if (method == "GET" && path == "/api/health")
            {
                SendJson(res, 200, Dict("status", "ok", "service", "EmpregaMap", "time", DateTime.UtcNow.ToString("o")));
                return;
            }

            if (method == "POST" && path == "/api/auth/login") { HandleLogin(req, res); return; }
            if (method == "POST" && path == "/api/auth/register") { HandleRegister(req, res); return; }
            if (method == "POST" && path == "/api/auth/google") { HandleGoogleAuth(req, res); return; }
            if (method == "POST" && path == "/api/auth/forgot-password") { HandleForgotPassword(req, res); return; }
            if (method == "POST" && path == "/api/auth/reset-password") { HandleResetPassword(req, res); return; }

            if (method == "GET" && path == "/api/me") { HandleGetMe(req, res); return; }
            if (method == "PUT" && path == "/api/me") { HandleUpdateMe(req, res); return; }
            if (method == "GET" && path == "/api/me/export") { HandleExportMe(req, res); return; }
            if (method == "DELETE" && path == "/api/me") { HandleDeleteMe(req, res); return; }

            if (method == "GET" && path == "/api/companies") { HandleGetCompanies(req, res); return; }
            if (method == "POST" && path == "/api/companies") { HandleCreateCompany(req, res); return; }

            if (path.StartsWith("/api/companies/"))
            {
                string rest = path.Substring("/api/companies/".Length);
                string[] parts = rest.Split(new char[] { '/' }, StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length == 1 && method == "PUT") { HandleUpdateCompany(req, res, parts[0]); return; }
                if (parts.Length == 2 && parts[1] == "reviews" && method == "POST") { HandleCreateReview(req, res, parts[0]); return; }
                if (parts.Length == 2 && parts[1] == "apply" && method == "POST") { HandleApply(req, res, parts[0]); return; }
            }

            if (method == "GET" && path == "/api/applications") { HandleGetApplications(req, res); return; }
            if (method == "GET" && path == "/api/alerts") { HandleGetAlerts(req, res); return; }
            if (method == "POST" && path == "/api/alerts") { HandleCreateAlert(req, res); return; }
            if (method == "DELETE" && path.StartsWith("/api/alerts/"))
            {
                string id = path.Substring("/api/alerts/".Length);
                HandleDeleteAlert(req, res, id);
                return;
            }

            if (method == "GET" && path == "/api/b2b/analytics") { HandleB2BAnalytics(req, res); return; }
            if (method == "GET" && path == "/api/admin/moderation") { HandleGetModeration(req, res); return; }
            if (method == "POST" && path.StartsWith("/api/admin/moderation/") && path.EndsWith("/decision"))
            {
                string mid = path.Substring("/api/admin/moderation/".Length);
                mid = mid.Substring(0, mid.Length - "/decision".Length);
                HandleModerationDecision(req, res, mid);
                return;
            }

            if (method == "GET" && path == "/api/geocode/cep") { HandleGeocodeCep(req, res); return; }
            if (method == "GET" && path == "/api/config/public") { HandlePublicConfig(req, res); return; }
            if (method == "GET" && path == "/api/supabase/status") { HandleSupabaseStatus(req, res); return; }
            if (method == "GET" && path.StartsWith("/api/map/tile/")) { HandleCartoTileProxy(req, res, path); return; }
            if (method == "GET" && path == "/api/ai/status") { HandleAiStatus(req, res); return; }
            if (method == "POST" && path == "/api/ai/compare") { HandleAiCompare(req, res); return; }
            if (method == "POST" && path == "/api/ai/audit") { HandleAiAuditEndpoint(req, res); return; }

            SendJson(res, 404, Dict("error", "Rota API nao encontrada"));
        }

        // ==================== AUTH HANDLERS ====================

        private static void HandleLogin(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> body = ReadJsonBody(req);
            string email = Str(body, "email").Trim().ToLowerInvariant();
            string password = Str(body, "password");

            if (string.IsNullOrEmpty(email) || string.IsNullOrEmpty(password))
            {
                SendJson(res, 400, Dict("error", "Informe e-mail e senha."));
                return;
            }

            lock (_dbLock)
            {
                ArrayList users = ListProp(_db, "users");
                Dictionary<string, object> found = null;
                foreach (object o in users)
                {
                    Dictionary<string, object> u = o as Dictionary<string, object>;
                    if (u != null && Str(u, "email").ToLowerInvariant() == email)
                    {
                        found = u;
                        break;
                    }
                }

                if (found == null || !VerifyPassword(password, Str(found, "passwordSalt"), Str(found, "passwordHash")))
                {
                    SendJson(res, 401, Dict("error", "E-mail ou senha incorretos."));
                    return;
                }

                string token = IssueToken(Str(found, "id"), Str(found, "role"));
                SendJson(res, 200, Dict("token", token, "user", SanitizeUser(found)));
            }
        }

        private static void HandleRegister(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> body = ReadJsonBody(req);
            string email = Str(body, "email").Trim().ToLowerInvariant();
            string password = Str(body, "password");
            string fullName = Str(body, "fullName").Trim();
            string role = Str(body, "role").Trim().ToLowerInvariant();
            bool termsAccepted = Bool(body, "termsAccepted", false);
            bool lgpdAccepted = Bool(body, "lgpdAccepted", false);

            if (role != "company") role = "candidate";

            if (string.IsNullOrEmpty(fullName) || fullName.Length < 2)
            {
                SendJson(res, 400, Dict("error", "Informe seu nome completo ou nome social."));
                return;
            }
            if (!email.Contains("@") || !email.Contains("."))
            {
                SendJson(res, 400, Dict("error", "E-mail invalido."));
                return;
            }
            if (!IsStrongPassword(password))
            {
                SendJson(res, 400, Dict("error", "Senha deve ter pelo menos 8 caracteres, letra maiuscula, minuscula, numero e simbolo."));
                return;
            }
            if (!termsAccepted || !lgpdAccepted)
            {
                SendJson(res, 400, Dict("error", "Aceite explicito e separado dos Termos de Uso e Politica de Privacidade (LGPD) e obrigatorio."));
                return;
            }

            lock (_dbLock)
            {
                ArrayList users = ListProp(_db, "users");
                foreach (object o in users)
                {
                    Dictionary<string, object> u = o as Dictionary<string, object>;
                    if (u != null && Str(u, "email").ToLowerInvariant() == email)
                    {
                        SendJson(res, 409, Dict("error", "Este e-mail ja possui cadastro no EmpregaMap."));
                        return;
                    }
                }

                string salt = GenerateSalt();
                string hash = HashPassword(password, salt);
                string uid = "usr-" + Guid.NewGuid().ToString("N").Substring(0, 10);
                string now = DateTime.UtcNow.ToString("o");

                Dictionary<string, object> newUser = CreateDefaultUser(uid, email, fullName, role, "email", "");
                newUser["passwordSalt"] = salt;
                newUser["passwordHash"] = hash;
                newUser["termsAcceptedAt"] = now;
                newUser["lgpdAcceptedAt"] = now;
                newUser["needsLocationOnboarding"] = true;

                users.Add(newUser);
                SaveDatabase();

                Dictionary<string, object> userSnap = CloneDict(newUser);
                ThreadPool.QueueUserWorkItem(delegate(object st) { SyncUserToSupabase(userSnap); });

                string token = IssueToken(uid, role);
                SendJson(res, 201, Dict("token", token, "user", SanitizeUser(newUser), "isNewAccount", true));
            }
        }

        private static void HandleGoogleAuth(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> body = ReadJsonBody(req);
            string idToken = Str(body, "idToken").Trim();
            string accessToken = Str(body, "accessToken").Trim();
            string email = Str(body, "email").Trim().ToLowerInvariant();
            string fullName = Str(body, "name").Trim();
            string avatar = Str(body, "avatar").Trim();
            bool termsAccepted = Bool(body, "termsAccepted", true);
            bool lgpdAccepted = Bool(body, "lgpdAccepted", true);

            // Verificacao oficial Google OAuth 2.0 quando token real e enviado pelo GIS
            if (!string.IsNullOrEmpty(idToken))
            {
                try
                {
                    using (WebClient wc = new WebClient())
                    {
                        wc.Encoding = Encoding.UTF8;
                        string json = wc.DownloadString("https://oauth2.googleapis.com/tokeninfo?id_token=" + Uri.EscapeDataString(idToken));
                        Dictionary<string, object> info = CreateSerializer().Deserialize<Dictionary<string, object>>(json);
                        if (info != null && !string.IsNullOrEmpty(Str(info, "email")))
                        {
                            email = Str(info, "email").Trim().ToLowerInvariant();
                            if (!string.IsNullOrEmpty(Str(info, "name"))) fullName = Str(info, "name").Trim();
                            if (!string.IsNullOrEmpty(Str(info, "picture"))) avatar = Str(info, "picture").Trim();
                        }
                    }
                }
                catch { }
            }
            else if (!string.IsNullOrEmpty(accessToken))
            {
                try
                {
                    using (WebClient wc = new WebClient())
                    {
                        wc.Encoding = Encoding.UTF8;
                        wc.Headers[HttpRequestHeader.Authorization] = "Bearer " + accessToken;
                        string json = wc.DownloadString("https://www.googleapis.com/oauth2/v3/userinfo");
                        Dictionary<string, object> info = CreateSerializer().Deserialize<Dictionary<string, object>>(json);
                        if (info != null && !string.IsNullOrEmpty(Str(info, "email")))
                        {
                            email = Str(info, "email").Trim().ToLowerInvariant();
                            if (!string.IsNullOrEmpty(Str(info, "name"))) fullName = Str(info, "name").Trim();
                            if (!string.IsNullOrEmpty(Str(info, "picture"))) avatar = Str(info, "picture").Trim();
                        }
                    }
                }
                catch { }
            }

            if (string.IsNullOrEmpty(email)) email = "usuario.google@gmail.com";
            if (string.IsNullOrEmpty(fullName)) fullName = "Visitante Google";

            lock (_dbLock)
            {
                ArrayList users = ListProp(_db, "users");
                Dictionary<string, object> existing = null;
                foreach (object o in users)
                {
                    Dictionary<string, object> u = o as Dictionary<string, object>;
                    if (u != null && Str(u, "email").ToLowerInvariant() == email)
                    {
                        existing = u;
                        break;
                    }
                }

                if (existing != null)
                {
                    if (string.IsNullOrEmpty(Str(existing, "avatarUrl")) && !string.IsNullOrEmpty(avatar))
                        existing["avatarUrl"] = avatar;
                    SaveDatabase();
                    Dictionary<string, object> exSnap = CloneDict(existing);
                    ThreadPool.QueueUserWorkItem(delegate(object st) { SyncUserToSupabase(exSnap); });
                    string token = IssueToken(Str(existing, "id"), Str(existing, "role"));
                    SendJson(res, 200, Dict("token", token, "user", SanitizeUser(existing), "isNewAccount", false));
                    return;
                }

                string uid = "usr-" + Guid.NewGuid().ToString("N").Substring(0, 10);
                string now = DateTime.UtcNow.ToString("o");
                Dictionary<string, object> newUser = CreateDefaultUser(uid, email, fullName, "candidate", "google", avatar);
                if (termsAccepted) newUser["termsAcceptedAt"] = now;
                if (lgpdAccepted) newUser["lgpdAcceptedAt"] = now;
                newUser["needsLocationOnboarding"] = true;

                users.Add(newUser);
                SaveDatabase();

                Dictionary<string, object> nuSnap = CloneDict(newUser);
                ThreadPool.QueueUserWorkItem(delegate(object st) { SyncUserToSupabase(nuSnap); });

                string newToken = IssueToken(uid, "candidate");
                SendJson(res, 201, Dict("token", newToken, "user", SanitizeUser(newUser), "isNewAccount", true));
            }
        }

        private static void HandleForgotPassword(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> body = ReadJsonBody(req);
            string email = Str(body, "email").Trim().ToLowerInvariant();
            string code = new Random().Next(100000, 999999).ToString();

            lock (_dbLock)
            {
                ArrayList resets = ListProp(_db, "passwordResets");
                resets.Add(Dict("email", email, "code", code, "expiresAt", DateTime.UtcNow.AddMinutes(30).ToString("o")));
                SaveDatabase();
            }

            SendJson(res, 200, Dict(
                "message", "Se o e-mail estiver cadastrado, enviamos um codigo de recuperacao.",
                "previewCode", code
            ));
        }

        private static void HandleResetPassword(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> body = ReadJsonBody(req);
            string email = Str(body, "email").Trim().ToLowerInvariant();
            string code = Str(body, "code").Trim();
            string newPass = Str(body, "newPassword");

            if (!IsStrongPassword(newPass))
            {
                SendJson(res, 400, Dict("error", "A nova senha nao atende aos requisitos minimos de seguranca."));
                return;
            }

            lock (_dbLock)
            {
                ArrayList resets = ListProp(_db, "passwordResets");
                bool validCode = false;
                for (int i = resets.Count - 1; i >= 0; i--)
                {
                    Dictionary<string, object> r = resets[i] as Dictionary<string, object>;
                    if (r != null && Str(r, "email") == email && Str(r, "code") == code)
                    {
                        validCode = true;
                        resets.RemoveAt(i);
                        break;
                    }
                }
                if (!validCode)
                {
                    SendJson(res, 400, Dict("error", "Codigo de recuperacao invalido ou expirado."));
                    return;
                }

                ArrayList users = ListProp(_db, "users");
                foreach (object o in users)
                {
                    Dictionary<string, object> u = o as Dictionary<string, object>;
                    if (u != null && Str(u, "email").ToLowerInvariant() == email)
                    {
                        string salt = GenerateSalt();
                        u["passwordSalt"] = salt;
                        u["passwordHash"] = HashPassword(newPass, salt);
                        SaveDatabase();
                        SendJson(res, 200, Dict("message", "Senha redefinida com sucesso."));
                        return;
                    }
                }
                SendJson(res, 404, Dict("error", "Conta nao encontrada."));
            }
        }

        // ==================== PROFILE & LGPD ====================

        private static void HandleGetMe(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> user = Authenticate(req);
            if (user == null) { SendJson(res, 401, Dict("error", "Nao autenticado.")); return; }
            SendJson(res, 200, Dict("user", SanitizeUser(user)));
        }

        private static void HandleUpdateMe(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Nao autenticado.")); return; }
            string uid = Str(authUser, "id");
            Dictionary<string, object> body = ReadJsonBody(req);

            lock (_dbLock)
            {
                Dictionary<string, object> u = FindUserById(uid);
                if (u == null) { SendJson(res, 404, Dict("error", "Usuario nao encontrado.")); return; }

                string[] editableStrings = new string[] {
                    "fullName", "socialName", "birthDate", "genderPronouns", "phoneWhatsapp",
                    "bio", "avatarUrl", "cep", "street", "number", "neighborhood", "city", "state",
                    "careerArea", "resumeName", "resumeSummary"
                };
                foreach (string key in editableStrings)
                {
                    if (body.ContainsKey(key)) u[key] = body[key] ?? "";
                }

                if (body.ContainsKey("age")) u["age"] = Num(body, "age", 0);
                if (body.ContainsKey("targetSalary")) u["targetSalary"] = Num(body, "targetSalary", 0);
                if (body.ContainsKey("alertRadiusKm")) u["alertRadiusKm"] = Num(body, "alertRadiusKm", 10);
                if (body.ContainsKey("lat")) u["lat"] = body["lat"];
                if (body.ContainsKey("lng")) u["lng"] = body["lng"];
                if (body.ContainsKey("needsLocationOnboarding")) u["needsLocationOnboarding"] = Bool(body, "needsLocationOnboarding", false);

                if (body.ContainsKey("consents") && body["consents"] is Dictionary<string, object>)
                {
                    Dictionary<string, object> incoming = (Dictionary<string, object>)body["consents"];
                    Dictionary<string, object> cur = DictProp(u, "consents");
                    foreach (KeyValuePair<string, object> kv in incoming)
                    {
                        cur[kv.Key] = kv.Value;
                    }
                    u["consents"] = cur;

                    // LGPD: if residence storage is revoked, clear stored address fields
                    if (cur.ContainsKey("storeResidenceAddress") && !Bool(cur, "storeResidenceAddress", true))
                    {
                        u["cep"] = "";
                        u["street"] = "";
                        u["number"] = "";
                        u["neighborhood"] = "";
                    }
                }

                u["updatedAt"] = DateTime.UtcNow.ToString("o");
                SaveDatabase();
                Dictionary<string, object> uSnap = CloneDict(u);
                ThreadPool.QueueUserWorkItem(delegate(object st) { SyncUserToSupabase(uSnap); });
                SendJson(res, 200, Dict("user", SanitizeUser(u)));
            }
        }

        private static void HandleExportMe(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Nao autenticado.")); return; }
            string uid = Str(authUser, "id");

            lock (_dbLock)
            {
                Dictionary<string, object> u = FindUserById(uid);
                if (u == null) { SendJson(res, 404, Dict("error", "Usuario nao encontrado.")); return; }

                ArrayList myApps = new ArrayList();
                foreach (object o in ListProp(_db, "applications"))
                {
                    Dictionary<string, object> a = o as Dictionary<string, object>;
                    if (a != null && Str(a, "userId") == uid) myApps.Add(a);
                }

                ArrayList myAlerts = new ArrayList();
                foreach (object o in ListProp(_db, "alerts"))
                {
                    Dictionary<string, object> al = o as Dictionary<string, object>;
                    if (al != null && Str(al, "userId") == uid) myAlerts.Add(al);
                }

                Dictionary<string, object> exportBundle = Dict(
                    "exportedAt", DateTime.UtcNow.ToString("o"),
                    "legalBasis", "LGPD Lei 13.709/2018 - Art. 18, V (Portabilidade de Dados)",
                    "personalData", SanitizeUser(u),
                    "applicationsHistory", myApps,
                    "proximityAlerts", myAlerts,
                    "anonymizedContributionsNotice", "Avaliacoes salariais e de cultura enviadas sao anonimizadas por design e nao sao vinculadas a sua identidade civil."
                );

                res.Headers["Content-Disposition"] = "attachment; filename=\"empregamap-dados-lgpd.json\"";
                SendJson(res, 200, exportBundle);
            }
        }

        private static void HandleDeleteMe(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Nao autenticado.")); return; }
            string uid = Str(authUser, "id");

            string deletedEmail = Str(authUser, "email");
            lock (_dbLock)
            {
                ArrayList users = ListProp(_db, "users");
                for (int i = users.Count - 1; i >= 0; i--)
                {
                    Dictionary<string, object> u = users[i] as Dictionary<string, object>;
                    if (u != null && Str(u, "id") == uid)
                    {
                        if (string.IsNullOrEmpty(deletedEmail)) deletedEmail = Str(u, "email");
                        users.RemoveAt(i);
                    }
                }

                ArrayList alerts = ListProp(_db, "alerts");
                for (int i = alerts.Count - 1; i >= 0; i--)
                {
                    Dictionary<string, object> al = alerts[i] as Dictionary<string, object>;
                    if (al != null && Str(al, "userId") == uid) alerts.RemoveAt(i);
                }

                ArrayList apps = ListProp(_db, "applications");
                for (int i = apps.Count - 1; i >= 0; i--)
                {
                    Dictionary<string, object> ap = apps[i] as Dictionary<string, object>;
                    if (ap != null && Str(ap, "userId") == uid) apps.RemoveAt(i);
                }

                SaveDatabase();
                ThreadPool.QueueUserWorkItem(delegate(object st) { DeleteUserFromSupabase(uid, deletedEmail); });
                SendJson(res, 200, Dict(
                    "deleted", true,
                    "message", "Todos os seus dados pessoais foram excluidos permanentemente (Art. 18, VI da LGPD)."
                ));
            }
        }

        // ==================== COMPANIES, REVIEWS & APPLICATIONS ====================

        private static void HandleGetCompanies(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            string role = authUser != null ? Str(authUser, "role") : "";
            string uid = authUser != null ? Str(authUser, "id") : "";
            bool includeAll = req.QueryString["includePending"] == "1" && (role == "admin" || role == "company");

            RefreshCompaniesFromSupabaseIfStale();

            lock (_dbLock)
            {
                ArrayList companies = ListProp(_db, "companies");
                ArrayList reviews = ListProp(_db, "reviews");
                ArrayList result = new ArrayList();

                foreach (object o in companies)
                {
                    Dictionary<string, object> c = o as Dictionary<string, object>;
                    if (c == null) continue;
                    string status = Str(c, "moderationStatus");
                    if (status != "approved")
                    {
                        if (!includeAll) continue;
                        if (role != "admin" && Str(c, "ownerUserId") != uid && Str(c, "submittedByUserId") != uid) continue;
                    }

                    Dictionary<string, object> copy = CloneDict(c);
                    ArrayList compReviews = new ArrayList();
                    foreach (object ro in reviews)
                    {
                        Dictionary<string, object> r = ro as Dictionary<string, object>;
                        if (r != null && Str(r, "companyId") == Str(c, "id") && Str(r, "moderationStatus") == "approved")
                        {
                            compReviews.Add(r);
                        }
                    }
                    copy["reviews"] = compReviews;
                    result.Add(copy);
                }

                SendJson(res, 200, Dict("companies", result, "total", result.Count));
            }
        }

        private static void HandleCreateCompany(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Faca login para cadastrar uma empresa.")); return; }

            Dictionary<string, object> body = ReadJsonBody(req);
            string name = Str(body, "name").Trim();
            if (string.IsNullOrEmpty(name)) { SendJson(res, 400, Dict("error", "Nome da empresa e obrigatorio.")); return; }

            double salaryGross = Num(body, "salaryGross", 1800);
            double weeklyHours = Num(body, "weeklyHours", 44);
            double hourlyRate = Math.Round(salaryGross / ((weeklyHours > 0 ? weeklyHours : 44) * 4.33), 2);
            string tier = hourlyRate >= 18.0 ? "high" : (hourlyRate >= 11.5 ? "medium" : "low");

            string geminiKey = ResolveGeminiKey(req, body);
            Dictionary<string, object> audit = RunPrePublicationAudit(
                "company",
                name + " | Bairro: " + Str(body, "neighborhood") + " | Salario: R$ " + salaryGross.ToString("F2") + " | Escala: " + Str(body, "schedule") + " | Descricao: " + Str(body, "cultureSummary"),
                salaryGross,
                geminiKey
            );

            string cid = "comp-" + Guid.NewGuid().ToString("N").Substring(0, 8);
            string now = DateTime.UtcNow.ToString("o");
            string deadline = DateTime.UtcNow.AddHours(48).ToString("o");
            string role = Str(authUser, "role");

            Dictionary<string, object> company = Dict(
                "id", cid,
                "name", name,
                "cnpj", Str(body, "cnpj"),
                "sector", string.IsNullOrEmpty(Str(body, "sector")) ? "Servicos & Tecnologia" : Str(body, "sector"),
                "logoText", MakeInitials(name),
                "logoColor", "#0F4C81",
                "neighborhood", Str(body, "neighborhood"),
                "address", Str(body, "address"),
                "cep", Str(body, "cep"),
                "city", string.IsNullOrEmpty(Str(body, "city")) ? "Teresina" : Str(body, "city"),
                "state", string.IsNullOrEmpty(Str(body, "state")) ? "PI" : Str(body, "state"),
                "lat", Num(body, "lat", -5.0892),
                "lng", Num(body, "lng", -42.8016),
                "hasOpenJobs", Bool(body, "hasOpenJobs", true),
                "openRolesCount", (int)Num(body, "openRolesCount", 1),
                "openRoles", body.ContainsKey("openRoles") ? body["openRoles"] : new ArrayList(),
                "salaryGross", salaryGross,
                "hourlyRate", hourlyRate,
                "profitabilityTier", tier,
                "verificationSeal", role == "company" ? "rh_confirmed" : "collaborative_verified",
                "schedule", string.IsNullOrEmpty(Str(body, "schedule")) ? "5x2" : Str(body, "schedule"),
                "weeklyHours", weeklyHours,
                "nightShiftBonus", Bool(body, "nightShiftBonus", false),
                "nightShiftDetail", Str(body, "nightShiftDetail"),
                "hazardPay", Bool(body, "hazardPay", false),
                "hazardDetail", Str(body, "hazardDetail"),
                "benefits", body.ContainsKey("benefits") ? body["benefits"] : Dict("va", false, "vaAmount", 0, "healthPlan", false, "healthDetail", "Nao informado", "vt", true, "vtDetail", "Vale-Transporte", "homeOffice", false, "homeOfficeDetail", "Presencial"),
                "culture", Dict(
                    "leadership", 4.0,
                    "structure", 4.0,
                    "pace", string.IsNullOrEmpty(Str(body, "pace")) ? "Equilibrado" : Str(body, "pace"),
                    "summary", string.IsNullOrEmpty(Str(body, "cultureSummary")) ? "Empresa cadastrada aguardando verificacao de 48h." : Str(body, "cultureSummary")
                ),
                "busLines", body.ContainsKey("busLines") ? body["busLines"] : new ArrayList(new object[] { "04 - Circular", "501 - Centro/Zona Leste" }),
                "whatsappRh", Str(body, "whatsappRh"),
                "hrEmail", Str(body, "hrEmail"),
                "moderationStatus", "pending_48h",
                "moderationLabel", "Em Analise de Verificacao (Prazo de 48h antes da publicacao oficial)",
                "submittedByUserId", Str(authUser, "id"),
                "ownerUserId", role == "company" ? Str(authUser, "id") : "",
                "submittedAt", now,
                "reviewDeadlineAt", deadline,
                "geminiAudit", audit,
                "createdAt", now
            );

            lock (_dbLock)
            {
                ListProp(_db, "companies").Add(company);
                SaveDatabase();
            }

            SendJson(res, 201, Dict(
                "company", company,
                "message", "Cadastro enviado! Auditoria automatica concluida e enfileirada no prazo de 48h antes da publicacao oficial."
            ));
        }

        private static void HandleUpdateCompany(SimpleHttpRequest req, SimpleHttpResponse res, string cid)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Nao autenticado.")); return; }
            string role = Str(authUser, "role");
            string uid = Str(authUser, "id");
            Dictionary<string, object> body = ReadJsonBody(req);

            lock (_dbLock)
            {
                Dictionary<string, object> comp = FindCompanyById(cid);
                if (comp == null) { SendJson(res, 404, Dict("error", "Empresa nao encontrada.")); return; }

                bool isOwner = Str(comp, "ownerUserId") == uid || Str(authUser, "companyId") == cid;
                if (role != "admin" && !isOwner)
                {
                    SendJson(res, 403, Dict("error", "Sem permissao para editar esta unidade."));
                    return;
                }

                if (body.ContainsKey("hasOpenJobs")) comp["hasOpenJobs"] = Bool(body, "hasOpenJobs", true);
                if (body.ContainsKey("openRolesCount")) comp["openRolesCount"] = (int)Num(body, "openRolesCount", 0);
                if (body.ContainsKey("salaryGross"))
                {
                    double sg = Num(body, "salaryGross", Num(comp, "salaryGross", 2000));
                    double wh = Num(body, "weeklyHours", Num(comp, "weeklyHours", 44));
                    double hr = Math.Round(sg / ((wh > 0 ? wh : 44) * 4.33), 2);
                    comp["salaryGross"] = sg;
                    comp["weeklyHours"] = wh;
                    comp["hourlyRate"] = hr;
                    comp["profitabilityTier"] = hr >= 18.0 ? "high" : (hr >= 11.5 ? "medium" : "low");
                }
                if (body.ContainsKey("schedule")) comp["schedule"] = Str(body, "schedule");
                if (body.ContainsKey("benefits") && body["benefits"] is Dictionary<string, object>) comp["benefits"] = body["benefits"];
                if (body.ContainsKey("openRoles") && body["openRoles"] is ArrayList) comp["openRoles"] = body["openRoles"];

                SaveDatabase();
                Dictionary<string, object> compSnap = CloneDict(comp);
                ThreadPool.QueueUserWorkItem(delegate(object st) { SyncCompanyAndJobsToSupabase(compSnap); });
                SendJson(res, 200, Dict("company", comp));
            }
        }

        private static void HandleCreateReview(SimpleHttpRequest req, SimpleHttpResponse res, string cid)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Faca login para enviar avaliacao anonima.")); return; }

            Dictionary<string, object> body = ReadJsonBody(req);
            string comment = Str(body, "comment").Trim();
            double salaryReported = Num(body, "salaryReported", 0);
            if (string.IsNullOrEmpty(comment)) { SendJson(res, 400, Dict("error", "Escreva um breve relato objetivo.")); return; }

            string geminiKey = ResolveGeminiKey(req, body);
            Dictionary<string, object> audit = RunPrePublicationAudit("review", comment, salaryReported, geminiKey);

            // LGPD Anonymization: never store userId, name, or email in review object
            int aliasNum = new Random().Next(1000, 9999);
            Dictionary<string, object> review = Dict(
                "id", "rev-" + Guid.NewGuid().ToString("N").Substring(0, 8),
                "companyId", cid,
                "anonymousAlias", "Trabalhador Anonimo #" + aliasNum,
                "roleTitle", string.IsNullOrEmpty(Str(body, "roleTitle")) ? "Colaborador(a)" : Str(body, "roleTitle"),
                "salaryReported", salaryReported,
                "leadershipRating", Num(body, "leadershipRating", 4),
                "structureRating", Num(body, "structureRating", 4),
                "paceRating", Str(body, "paceRating"),
                "comment", comment,
                "moderationStatus", "pending_48h",
                "moderationLabel", "Em Analise de Verificacao (Prazo de 48h antes da publicacao oficial)",
                "geminiAudit", audit,
                "createdAt", DateTime.UtcNow.ToString("o")
            );

            lock (_dbLock)
            {
                if (FindCompanyById(cid) == null) { SendJson(res, 404, Dict("error", "Empresa nao encontrada.")); return; }
                ListProp(_db, "reviews").Add(review);
                SaveDatabase();
            }

            SendJson(res, 201, Dict(
                "review", review,
                "message", "Avaliacao anonimizada (LGPD) enviada para checagem Gemini e fila de 48h."
            ));
        }

        private static void HandleApply(SimpleHttpRequest req, SimpleHttpResponse res, string cid)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Faca login para se candidatar em 1 clique.")); return; }
            Dictionary<string, object> body = ReadJsonBody(req);

            lock (_dbLock)
            {
                Dictionary<string, object> u = FindUserById(Str(authUser, "id"));
                Dictionary<string, object> comp = FindCompanyById(cid);
                if (u == null || comp == null) { SendJson(res, 404, Dict("error", "Registro nao encontrado.")); return; }

                Dictionary<string, object> consents = DictProp(u, "consents");
                bool allowShare = Bool(consents, "shareResumeOnApply", false) || Bool(body, "consentGrantedNow", false);
                if (!allowShare)
                {
                    SendJson(res, 403, Dict(
                        "error", "Consentimento LGPD para compartilhamento de curriculo nao esta ativo.",
                        "code", "LGPD_CONSENT_REQUIRED"
                    ));
                    return;
                }

                if (Bool(body, "consentGrantedNow", false))
                {
                    consents["shareResumeOnApply"] = true;
                    u["consents"] = consents;
                }

                Dictionary<string, object> app = Dict(
                    "id", "app-" + Guid.NewGuid().ToString("N").Substring(0, 8),
                    "companyId", cid,
                    "companyName", Str(comp, "name"),
                    "roleTitle", string.IsNullOrEmpty(Str(body, "roleTitle")) ? "Candidatura Geral" : Str(body, "roleTitle"),
                    "userId", Str(u, "id"),
                    "applicantName", string.IsNullOrEmpty(Str(u, "socialName")) ? Str(u, "fullName") : Str(u, "socialName"),
                    "applicantEmail", Str(u, "email"),
                    "applicantPhone", Str(u, "phoneWhatsapp"),
                    "resumeName", string.IsNullOrEmpty(Str(u, "resumeName")) ? "Perfil_EmpregaMap.pdf" : Str(u, "resumeName"),
                    "resumeSummary", Str(u, "resumeSummary"),
                    "lgpdNote", "CEP e endereco residencial do candidato NAO compartilhados (Privacy by Design).",
                    "status", "Enviada ao RH",
                    "createdAt", DateTime.UtcNow.ToString("o")
                );

                ListProp(_db, "applications").Add(app);
                SaveDatabase();
                SendJson(res, 201, Dict("application", app, "message", "Candidatura em 1 clique enviada com seguranca (sem expor seu CEP/endereco)."));
            }
        }

        private static void HandleGetApplications(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Nao autenticado.")); return; }
            string uid = Str(authUser, "id");

            lock (_dbLock)
            {
                ArrayList result = new ArrayList();
                foreach (object o in ListProp(_db, "applications"))
                {
                    Dictionary<string, object> a = o as Dictionary<string, object>;
                    if (a != null && Str(a, "userId") == uid) result.Add(a);
                }
                SendJson(res, 200, Dict("applications", result));
            }
        }

        // ==================== PROXIMITY ALERTS ====================

        private static void HandleGetAlerts(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Nao autenticado.")); return; }
            string uid = Str(authUser, "id");

            lock (_dbLock)
            {
                ArrayList list = new ArrayList();
                foreach (object o in ListProp(_db, "alerts"))
                {
                    Dictionary<string, object> al = o as Dictionary<string, object>;
                    if (al != null && Str(al, "userId") == uid) list.Add(al);
                }
                SendJson(res, 200, Dict("alerts", list));
            }
        }

        private static void HandleCreateAlert(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Nao autenticado.")); return; }
            Dictionary<string, object> body = ReadJsonBody(req);

            Dictionary<string, object> alert = Dict(
                "id", "alt-" + Guid.NewGuid().ToString("N").Substring(0, 8),
                "userId", Str(authUser, "id"),
                "title", string.IsNullOrEmpty(Str(body, "title")) ? "Alerta de Vagas Proximas" : Str(body, "title"),
                "minSalary", Num(body, "minSalary", 2000),
                "maxRadiusKm", Num(body, "maxRadiusKm", 8),
                "scheduleFilter", Str(body, "scheduleFilter"),
                "requiredBenefits", body.ContainsKey("requiredBenefits") ? body["requiredBenefits"] : new ArrayList(),
                "active", true,
                "createdAt", DateTime.UtcNow.ToString("o")
            );

            lock (_dbLock)
            {
                ListProp(_db, "alerts").Add(alert);
                SaveDatabase();
            }
            SendJson(res, 201, Dict("alert", alert));
        }

        private static void HandleDeleteAlert(SimpleHttpRequest req, SimpleHttpResponse res, string id)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Nao autenticado.")); return; }
            string uid = Str(authUser, "id");

            lock (_dbLock)
            {
                ArrayList alerts = ListProp(_db, "alerts");
                for (int i = alerts.Count - 1; i >= 0; i--)
                {
                    Dictionary<string, object> al = alerts[i] as Dictionary<string, object>;
                    if (al != null && Str(al, "id") == id && Str(al, "userId") == uid)
                    {
                        alerts.RemoveAt(i);
                    }
                }
                SaveDatabase();
                SendJson(res, 200, Dict("deleted", true));
            }
        }

        // ==================== B2B ANALYTICS & ADMIN MODERATION ====================

        private static void HandleB2BAnalytics(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null) { SendJson(res, 401, Dict("error", "Nao autenticado.")); return; }
            string role = Str(authUser, "role");
            if (role != "company" && role != "admin")
            {
                SendJson(res, 403, Dict("error", "Acesso restrito ao Painel B2B."));
                return;
            }

            lock (_dbLock)
            {
                string uid = Str(authUser, "id");
                string linkedCid = Str(authUser, "companyId");
                ArrayList myCompanies = new ArrayList();
                foreach (object o in ListProp(_db, "companies"))
                {
                    Dictionary<string, object> c = o as Dictionary<string, object>;
                    if (c == null) continue;
                    if (role == "admin" || Str(c, "ownerUserId") == uid || (!string.IsNullOrEmpty(linkedCid) && Str(c, "id") == linkedCid))
                    {
                        myCompanies.Add(c);
                    }
                }

                // Privacy by Design: Aggregate only counts & averages, never individual candidate CEPs/locations
                ArrayList pool = ListProp(_db, "anonymousTalentPool");
                ArrayList realUsers = ListProp(_db, "users");
                ArrayList unitAnalytics = new ArrayList();

                foreach (object co in myCompanies)
                {
                    Dictionary<string, object> comp = co as Dictionary<string, object>;
                    double clat = Num(comp, "lat", -5.0892);
                    double clng = Num(comp, "lng", -42.8016);
                    double compSal = Num(comp, "salaryGross", 2500);

                    int within5km = 0;
                    int within10km = 0;
                    int salaryAligned = 0;
                    int wantVA = 0;
                    int wantHealth = 0;
                    int wantHomeOffice = 0;
                    int wantVT = 0;

                    foreach (object po in pool)
                    {
                        Dictionary<string, object> p = po as Dictionary<string, object>;
                        if (p == null) continue;
                        double d = HaversineKm(clat, clng, Num(p, "lat", 0), Num(p, "lng", 0));
                        if (d <= 5.0) within5km++;
                        if (d <= 10.0)
                        {
                            within10km++;
                            if (compSal >= Num(p, "targetSalary", 2000) * 0.9) salaryAligned++;
                            ArrayList wants = ListProp(p, "desiredBenefits");
                            if (wants.Contains("va")) wantVA++;
                            if (wants.Contains("healthPlan")) wantHealth++;
                            if (wants.Contains("homeOffice")) wantHomeOffice++;
                            if (wants.Contains("vt")) wantVT++;
                        }
                    }

                    foreach (object uo in realUsers)
                    {
                        Dictionary<string, object> u = uo as Dictionary<string, object>;
                        if (u == null || Str(u, "role") != "candidate") continue;
                        double ulat = Num(u, "lat", 0);
                        double ulng = Num(u, "lng", 0);
                        if (ulat == 0 && ulng == 0) continue;
                        double d = HaversineKm(clat, clng, ulat, ulng);
                        if (d <= 5.0) within5km++;
                        if (d <= 10.0)
                        {
                            within10km++;
                            if (compSal >= Num(u, "targetSalary", 2000) * 0.9) salaryAligned++;
                        }
                    }

                    int denom = within10km > 0 ? within10km : 1;
                    int alignmentPct = (int)Math.Round((double)salaryAligned * 100.0 / denom);

                    ArrayList unitApps = new ArrayList();
                    foreach (object ao in ListProp(_db, "applications"))
                    {
                        Dictionary<string, object> ap = ao as Dictionary<string, object>;
                        if (ap != null && Str(ap, "companyId") == Str(comp, "id"))
                        {
                            // Expose only application info explicitly consented, NEVER CEP/address
                            unitApps.Add(Dict(
                                "id", Str(ap, "id"),
                                "roleTitle", Str(ap, "roleTitle"),
                                "applicantName", Str(ap, "applicantName"),
                                "applicantEmail", Str(ap, "applicantEmail"),
                                "applicantPhone", Str(ap, "applicantPhone"),
                                "resumeName", Str(ap, "resumeName"),
                                "createdAt", Str(ap, "createdAt")
                            ));
                        }
                    }

                    unitAnalytics.Add(Dict(
                        "companyId", Str(comp, "id"),
                        "companyName", Str(comp, "name"),
                        "neighborhood", Str(comp, "neighborhood"),
                        "moderationStatus", Str(comp, "moderationStatus"),
                        "hasOpenJobs", Bool(comp, "hasOpenJobs", false),
                        "openRolesCount", (int)Num(comp, "openRolesCount", 0),
                        "candidatesWithin5km", within5km,
                        "candidatesWithin10km", within10km,
                        "salaryAlignmentPct", alignmentPct,
                        "benefitDemand", Dict(
                            "vaPct", (int)Math.Round((double)wantVA * 100.0 / denom),
                            "healthPct", (int)Math.Round((double)wantHealth * 100.0 / denom),
                            "homeOfficePct", (int)Math.Round((double)wantHomeOffice * 100.0 / denom),
                            "vtPct", (int)Math.Round((double)wantVT * 100.0 / denom)
                        ),
                        "applications", unitApps,
                        "lgpdNotice", "Dados agregados e anonimizados (Privacy by Design). CEPs e enderecos de candidatos nunca sao revelados."
                    ));
                }

                SendJson(res, 200, Dict("units", unitAnalytics, "companies", myCompanies));
            }
        }

        private static void HandleGetModeration(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null || Str(authUser, "role") != "admin")
            {
                SendJson(res, 403, Dict("error", "Acesso restrito a Moderacao / Admin."));
                return;
            }

            lock (_dbLock)
            {
                ArrayList items = new ArrayList();
                foreach (object co in ListProp(_db, "companies"))
                {
                    Dictionary<string, object> c = co as Dictionary<string, object>;
                    if (c == null) continue;
                    if (Str(c, "moderationStatus") == "pending_48h")
                    {
                        items.Add(Dict(
                            "itemId", Str(c, "id"),
                            "type", "company",
                            "title", Str(c, "name"),
                            "subtitle", Str(c, "neighborhood") + " - R$ " + Num(c, "salaryGross", 0).ToString("F2"),
                            "submittedAt", Str(c, "submittedAt"),
                            "reviewDeadlineAt", Str(c, "reviewDeadlineAt"),
                            "geminiAudit", c.ContainsKey("geminiAudit") ? c["geminiAudit"] : null,
                            "payload", c
                        ));
                    }
                }
                foreach (object ro in ListProp(_db, "reviews"))
                {
                    Dictionary<string, object> r = ro as Dictionary<string, object>;
                    if (r == null) continue;
                    if (Str(r, "moderationStatus") == "pending_48h")
                    {
                        Dictionary<string, object> comp = FindCompanyById(Str(r, "companyId"));
                        string cname = comp != null ? Str(comp, "name") : Str(r, "companyId");
                        items.Add(Dict(
                            "itemId", Str(r, "id"),
                            "type", "review",
                            "title", "Avaliacao Anonima: " + cname,
                            "subtitle", Str(r, "anonymousAlias") + " - " + Str(r, "roleTitle"),
                            "submittedAt", Str(r, "createdAt"),
                            "reviewDeadlineAt", DateTime.UtcNow.AddHours(48).ToString("o"),
                            "geminiAudit", r.ContainsKey("geminiAudit") ? r["geminiAudit"] : null,
                            "payload", r
                        ));
                    }
                }
                SendJson(res, 200, Dict("queue", items));
            }
        }

        private static void HandleModerationDecision(SimpleHttpRequest req, SimpleHttpResponse res, string itemId)
        {
            Dictionary<string, object> authUser = Authenticate(req);
            if (authUser == null || Str(authUser, "role") != "admin")
            {
                SendJson(res, 403, Dict("error", "Acesso restrito a Moderacao / Admin."));
                return;
            }
            Dictionary<string, object> body = ReadJsonBody(req);
            string decision = Str(body, "decision"); // approved | rejected

            if (decision != "approved" && decision != "rejected")
            {
                SendJson(res, 400, Dict("error", "Decisao invalida (use approved ou rejected)."));
                return;
            }

            lock (_dbLock)
            {
                Dictionary<string, object> comp = FindCompanyById(itemId);
                if (comp != null)
                {
                    comp["moderationStatus"] = decision;
                    comp["moderationLabel"] = decision == "approved" ? "Publicado Oficialmente" : "Reprovado na Moderacao";
                    SaveDatabase();
                    if (decision == "approved")
                    {
                        Dictionary<string, object> compSnap = CloneDict(comp);
                        ThreadPool.QueueUserWorkItem(delegate(object st) { SyncCompanyAndJobsToSupabase(compSnap); });
                    }
                    SendJson(res, 200, Dict("updated", true, "type", "company", "status", decision));
                    return;
                }

                foreach (object ro in ListProp(_db, "reviews"))
                {
                    Dictionary<string, object> r = ro as Dictionary<string, object>;
                    if (r != null && Str(r, "id") == itemId)
                    {
                        r["moderationStatus"] = decision;
                        r["moderationLabel"] = decision == "approved" ? "Publicado Anonimamente" : "Reprovado na Moderacao";
                        SaveDatabase();
                        SendJson(res, 200, Dict("updated", true, "type", "review", "status", decision));
                        return;
                    }
                }
                SendJson(res, 404, Dict("error", "Item na fila nao encontrado."));
            }
        }

        // ==================== VIACEP & GEOCODE HELPER ====================

        private static void HandleGeocodeCep(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            string cep = (req.QueryString["cep"] ?? "").Replace("-", "").Trim();
            if (cep.Length != 8)
            {
                SendJson(res, 400, Dict("error", "CEP deve conter 8 digitos."));
                return;
            }

            Dictionary<string, object> viaCepData = null;
            try
            {
                using (WebClient wc = new WebClient())
                {
                    wc.Encoding = Encoding.UTF8;
                    wc.Headers["User-Agent"] = "EmpregaMap/1.0";
                    string json = wc.DownloadString("https://viacep.com.br/ws/" + cep + "/json/");
                    viaCepData = CreateSerializer().Deserialize<Dictionary<string, object>>(json);
                }
            }
            catch { }

            if (viaCepData == null || Bool(viaCepData, "erro", false))
            {
                // Fallback smart Piauí/Teresina CEP prefix lookup when offline/sandboxed
                viaCepData = FallbackCepLookup(cep);
                if (viaCepData == null)
                {
                    SendJson(res, 404, Dict("error", "CEP nao encontrado."));
                    return;
                }
            }

            string bairro = Str(viaCepData, "bairro");
            string localidade = Str(viaCepData, "localidade");
            string uf = Str(viaCepData, "uf");
            double[] coords = ResolveCoords(bairro, localidade, uf, cep);

            SendJson(res, 200, Dict(
                "cep", FormatCep(cep),
                "street", Str(viaCepData, "logradouro"),
                "neighborhood", bairro,
                "city", localidade,
                "state", uf,
                "lat", coords[0],
                "lng", coords[1]
            ));
        }

        // ==================== SUPABASE INTEGRATION ====================

        private static DateTime _lastSupabaseRefreshUtc = DateTime.MinValue;
        private static bool _supabaseRlsWriteBlocked = false;
        private static readonly object _supaLock = new object();

        private static string GetSupabaseBaseUrl()
        {
            string raw = ResolveEnvSetting("SUPABASE_URL");
            if (string.IsNullOrEmpty(raw)) return "";
            string clean = raw.Trim().TrimEnd('/');
            if (!clean.EndsWith("/rest/v1", StringComparison.OrdinalIgnoreCase))
            {
                clean = clean + "/rest/v1";
            }
            return clean;
        }

        private static string GetSupabaseAnonKey()
        {
            return ResolveEnvSetting("SUPABASE_ANON_KEY", "SUPABASE_KEY");
        }

        private static string ToDeterministicUuid(string rawId)
        {
            using (MD5 md5 = MD5.Create())
            {
                byte[] hash = md5.ComputeHash(Encoding.UTF8.GetBytes("EmpregaMap::" + (rawId ?? "")));
                hash[6] = (byte)((hash[6] & 0x0F) | 0x40);
                hash[8] = (byte)((hash[8] & 0x3F) | 0x80);
                return new Guid(hash).ToString();
            }
        }

        private static bool SupabaseHttp(string method, string relativeUrl, string jsonBody, string preferHeader, out int statusCode, out string respBody)
        {
            statusCode = 0;
            respBody = "";
            string baseUrl = GetSupabaseBaseUrl();
            string apiKey = GetSupabaseAnonKey();
            if (string.IsNullOrEmpty(baseUrl) || string.IsNullOrEmpty(apiKey)) return false;

            try
            {
                string fullUrl = baseUrl + relativeUrl;
                using (TimeoutWebClient wc = new TimeoutWebClient(4500))
                {
                    wc.Encoding = Encoding.UTF8;
                    wc.Headers["apikey"] = apiKey;
                    if (apiKey.StartsWith("eyJ", StringComparison.Ordinal))
                    {
                        wc.Headers[HttpRequestHeader.Authorization] = "Bearer " + apiKey;
                    }
                    if (!string.IsNullOrEmpty(preferHeader)) wc.Headers["Prefer"] = preferHeader;

                    if (method == "GET")
                    {
                        respBody = wc.DownloadString(fullUrl);
                        statusCode = 200;
                        return true;
                    }
                    else
                    {
                        wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                        respBody = wc.UploadString(fullUrl, method, jsonBody ?? "{}");
                        statusCode = 200;
                        return true;
                    }
                }
            }
            catch (WebException wex)
            {
                HttpWebResponse hr = wex.Response as HttpWebResponse;
                if (hr != null)
                {
                    statusCode = (int)hr.StatusCode;
                    try
                    {
                        using (StreamReader sr = new StreamReader(hr.GetResponseStream(), Encoding.UTF8))
                        {
                            respBody = sr.ReadToEnd();
                        }
                    }
                    catch { }
                    if (statusCode == 401 || statusCode == 403 || (respBody != null && respBody.Contains("42501")))
                    {
                        _supabaseRlsWriteBlocked = true;
                    }
                }
            }
            catch (Exception ex)
            {
                respBody = ex.Message;
            }
            return false;
        }

        private static void HandleSupabaseStatus(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            string baseUrl = GetSupabaseBaseUrl();
            string apiKey = GetSupabaseAnonKey();
            bool configured = !string.IsNullOrEmpty(baseUrl) && !string.IsNullOrEmpty(apiKey);
            if (!configured)
            {
                SendJson(res, 200, Dict("configured", false, "connected", false));
                return;
            }

            Dictionary<string, object> counts = new Dictionary<string, object>();
            bool allReadOk = true;
            string[] tables = new string[] { "empresas", "vagas", "comparacoes_ia", "usuarios_lgpd" };
            foreach (string t in tables)
            {
                int sc; string body;
                if (SupabaseHttp("GET", "/" + t + "?select=id", null, null, out sc, out body))
                {
                    try
                    {
                        ArrayList arr = CreateSerializer().Deserialize<ArrayList>(body);
                        counts[t] = arr != null ? arr.Count : 0;
                    }
                    catch
                    {
                        counts[t] = 0;
                    }
                }
                else
                {
                    allReadOk = false;
                    counts[t] = -1;
                }
            }

            int localCount = 0;
            lock (_dbLock)
            {
                localCount = ListProp(_db, "companies").Count;
            }

            SendJson(res, 200, Dict(
                "configured", true,
                "connected", allReadOk,
                "tables", counts,
                "rlsWriteRestricted", _supabaseRlsWriteBlocked,
                "teresinaLocalCompanies", localCount
            ));
        }

        private static void SyncSupabaseOnStartup()
        {
            if (string.IsNullOrEmpty(GetSupabaseBaseUrl()) || string.IsNullOrEmpty(GetSupabaseAnonKey())) return;
            try
            {
                RefreshCompaniesFromSupabaseIfStale(true);

                // Se empresas no Supabase estiver vazia, tenta popular com as empresas de Teresina (respeitando RLS)
                int sc; string body;
                if (SupabaseHttp("GET", "/empresas?select=id&limit=1", null, null, out sc, out body))
                {
                    ArrayList existing = CreateSerializer().Deserialize<ArrayList>(body);
                    if (existing != null && existing.Count == 0)
                    {
                        ArrayList toSeed = new ArrayList();
                        lock (_dbLock)
                        {
                            foreach (object o in ListProp(_db, "companies"))
                            {
                                Dictionary<string, object> c = o as Dictionary<string, object>;
                                if (c != null && Str(c, "moderationStatus") == "approved") toSeed.Add(CloneDict(c));
                            }
                        }
                        foreach (object o in toSeed)
                        {
                            if (_supabaseRlsWriteBlocked) break;
                            SyncCompanyAndJobsToSupabase(o as Dictionary<string, object>);
                        }
                    }
                }
            }
            catch { }
        }

        private static void RefreshCompaniesFromSupabaseIfStale(bool force = false)
        {
            if (string.IsNullOrEmpty(GetSupabaseBaseUrl()) || string.IsNullOrEmpty(GetSupabaseAnonKey())) return;
            lock (_supaLock)
            {
                if (!force && (DateTime.UtcNow - _lastSupabaseRefreshUtc).TotalSeconds < 30) return;
                _lastSupabaseRefreshUtc = DateTime.UtcNow;
            }

            int scEmp; string bodyEmp;
            if (!SupabaseHttp("GET", "/empresas?select=*", null, null, out scEmp, out bodyEmp)) return;

            ArrayList remoteEmp = null;
            try { remoteEmp = CreateSerializer().Deserialize<ArrayList>(bodyEmp); } catch { }
            if (remoteEmp == null || remoteEmp.Count == 0) return;

            Dictionary<string, ArrayList> vagasByEmpresa = new Dictionary<string, ArrayList>();
            int scVag; string bodyVag;
            if (SupabaseHttp("GET", "/vagas?select=*", null, null, out scVag, out bodyVag))
            {
                try
                {
                    ArrayList remoteVag = CreateSerializer().Deserialize<ArrayList>(bodyVag);
                    if (remoteVag != null)
                    {
                        foreach (object vo in remoteVag)
                        {
                            Dictionary<string, object> v = vo as Dictionary<string, object>;
                            if (v == null) continue;
                            string eid = Str(v, "empresa_id");
                            if (!vagasByEmpresa.ContainsKey(eid)) vagasByEmpresa[eid] = new ArrayList();
                            vagasByEmpresa[eid].Add(v);
                        }
                    }
                }
                catch { }
            }

            lock (_dbLock)
            {
                ArrayList localComps = ListProp(_db, "companies");
                bool changed = false;

                foreach (object eo in remoteEmp)
                {
                    Dictionary<string, object> re = eo as Dictionary<string, object>;
                    if (re == null) continue;
                    string rid = Str(re, "id");
                    string rname = Str(re, "nome");
                    if (string.IsNullOrEmpty(rname)) continue;

                    Dictionary<string, object> matched = null;
                    foreach (object lo in localComps)
                    {
                        Dictionary<string, object> lc = lo as Dictionary<string, object>;
                        if (lc == null) continue;
                        if (Str(lc, "id") == rid || ToDeterministicUuid(Str(lc, "id")) == rid ||
                            string.Equals(Str(lc, "name"), rname, StringComparison.OrdinalIgnoreCase))
                        {
                            matched = lc;
                            break;
                        }
                    }

                    double sal = Num(re, "salario_mensal", 2500);
                    double hr = Num(re, "valor_hora", Math.Round(sal / (44 * 4.33), 2));
                    string tier = hr >= 18.0 ? "high" : (hr >= 11.5 ? "medium" : "low");

                    ArrayList remoteRoles = new ArrayList();
                    int openCount = 0;
                    if (vagasByEmpresa.ContainsKey(rid))
                    {
                        foreach (object vo in vagasByEmpresa[rid])
                        {
                            Dictionary<string, object> v = vo as Dictionary<string, object>;
                            bool aberta = Bool(v, "aberta", true);
                            int qtd = (int)Num(v, "quantidade_vagas", 1);
                            if (aberta) openCount += Math.Max(1, qtd);
                            remoteRoles.Add(Dict(
                                "title", Str(v, "titulo"),
                                "department", Str(re, "setor"),
                                "vacancies", Math.Max(1, qtd),
                                "salaryGross", sal,
                                "hourlyRate", hr,
                                "schedule", string.IsNullOrEmpty(Str(re, "escala")) ? "5x2" : Str(re, "escala"),
                                "weeklyHours", 44
                            ));
                        }
                    }

                    if (matched == null)
                    {
                        Dictionary<string, object> ben = Dict("va", true, "vaAmount", 450, "healthPlan", true, "healthDetail", "Plano Corporativo", "vt", true, "vtDetail", "Vale-Transporte", "homeOffice", false, "homeOfficeDetail", "Presencial");
                        if (re.ContainsKey("beneficios") && re["beneficios"] is Dictionary<string, object>)
                        {
                            ben = (Dictionary<string, object>)re["beneficios"];
                        }
                        Dictionary<string, object> nc = Dict(
                            "id", string.IsNullOrEmpty(rid) ? ("supa-" + Guid.NewGuid().ToString("N").Substring(0, 8)) : rid,
                            "name", rname,
                            "cnpj", "",
                            "sector", string.IsNullOrEmpty(Str(re, "setor")) ? "Serviços" : Str(re, "setor"),
                            "logoText", MakeInitials(rname),
                            "logoColor", "#0F4C81",
                            "neighborhood", string.IsNullOrEmpty(Str(re, "bairro")) ? "Centro" : Str(re, "bairro"),
                            "address", Str(re, "bairro") + ", " + (string.IsNullOrEmpty(Str(re, "cidade")) ? "Teresina" : Str(re, "cidade")),
                            "cep", "64000-000",
                            "city", string.IsNullOrEmpty(Str(re, "cidade")) ? "Teresina" : Str(re, "cidade"),
                            "state", "PI",
                            "lat", Num(re, "latitude", -5.0892),
                            "lng", Num(re, "longitude", -42.8016),
                            "hasOpenJobs", openCount > 0 || remoteRoles.Count > 0,
                            "openRolesCount", Math.Max(openCount, remoteRoles.Count),
                            "openRoles", remoteRoles,
                            "salaryGross", sal,
                            "hourlyRate", hr,
                            "profitabilityTier", tier,
                            "verificationSeal", "rh_confirmed",
                            "schedule", string.IsNullOrEmpty(Str(re, "escala")) ? "5x2" : Str(re, "escala"),
                            "weeklyHours", 44,
                            "nightShiftBonus", false,
                            "nightShiftDetail", "",
                            "hazardPay", false,
                            "hazardDetail", "",
                            "benefits", ben,
                            "culture", Dict("leadership", 4.2, "structure", 4.2, "pace", "Equilibrado", "summary", "Unidade sincronizada via Supabase."),
                            "busLines", new ArrayList(new object[] { "04 - Circular", "501 - Centro" }),
                            "whatsappRh", "",
                            "hrEmail", "",
                            "moderationStatus", "approved",
                            "moderationLabel", "Publicado Oficialmente",
                            "createdAt", DateTime.UtcNow.ToString("o")
                        );
                        localComps.Add(nc);
                        changed = true;
                    }
                    else if (remoteRoles.Count > 0)
                    {
                        matched["openRoles"] = remoteRoles;
                        matched["openRolesCount"] = openCount;
                        matched["hasOpenJobs"] = openCount > 0;
                        changed = true;
                    }
                }

                if (changed) SaveDatabase();
            }
        }

        private static void SyncCompanyAndJobsToSupabase(Dictionary<string, object> comp)
        {
            if (comp == null || string.IsNullOrEmpty(GetSupabaseBaseUrl()) || string.IsNullOrEmpty(GetSupabaseAnonKey())) return;
            string compUuid = ToDeterministicUuid(Str(comp, "id"));
            Dictionary<string, object> empRow = Dict(
                "id", compUuid,
                "nome", Str(comp, "name"),
                "setor", Str(comp, "sector"),
                "bairro", Str(comp, "neighborhood"),
                "cidade", string.IsNullOrEmpty(Str(comp, "city")) ? "Teresina" : Str(comp, "city"),
                "latitude", Num(comp, "lat", -5.0892),
                "longitude", Num(comp, "lng", -42.8016),
                "salario_mensal", Num(comp, "salaryGross", 0),
                "valor_hora", Num(comp, "hourlyRate", 0),
                "escala", Str(comp, "schedule"),
                "beneficios", comp.ContainsKey("benefits") ? comp["benefits"] : new Dictionary<string, object>()
            );

            int sc; string body;
            string payload = CreateSerializer().Serialize(empRow);
            if (SupabaseHttp("POST", "/empresas", payload, "resolution=merge-duplicates,return=representation", out sc, out body))
            {
                ArrayList roles = ListProp(comp, "openRoles");
                int idx = 0;
                foreach (object ro in roles)
                {
                    Dictionary<string, object> r = ro as Dictionary<string, object>;
                    if (r == null) continue;
                    idx++;
                    Dictionary<string, object> vagRow = Dict(
                        "id", ToDeterministicUuid(Str(comp, "id") + "::role::" + idx),
                        "empresa_id", compUuid,
                        "titulo", Str(r, "title"),
                        "aberta", Bool(comp, "hasOpenJobs", true),
                        "quantidade_vagas", (int)Num(r, "vacancies", 1)
                    );
                    int vsc; string vb;
                    SupabaseHttp("POST", "/vagas", CreateSerializer().Serialize(vagRow), "resolution=merge-duplicates", out vsc, out vb);
                }
            }
        }

        private static void SyncUserToSupabase(Dictionary<string, object> u)
        {
            if (u == null || string.IsNullOrEmpty(GetSupabaseBaseUrl()) || string.IsNullOrEmpty(GetSupabaseAnonKey())) return;
            Dictionary<string, object> row = Dict(
                "id", ToDeterministicUuid(Str(u, "id")),
                "email", Str(u, "email"),
                "nome", string.IsNullOrEmpty(Str(u, "socialName")) ? Str(u, "fullName") : Str(u, "socialName"),
                "atualizado_em", DateTime.UtcNow.ToString("o")
            );
            int sc; string body;
            SupabaseHttp("POST", "/usuarios_lgpd", CreateSerializer().Serialize(row), "resolution=merge-duplicates", out sc, out body);
        }

        private static void DeleteUserFromSupabase(string uid, string email)
        {
            if (string.IsNullOrEmpty(GetSupabaseBaseUrl()) || string.IsNullOrEmpty(GetSupabaseAnonKey())) return;
            int sc; string body;
            if (!string.IsNullOrEmpty(email))
            {
                SupabaseHttp("DELETE", "/usuarios_lgpd?email=eq." + Uri.EscapeDataString(email), null, null, out sc, out body);
            }
            if (!string.IsNullOrEmpty(uid))
            {
                SupabaseHttp("DELETE", "/usuarios_lgpd?id=eq." + Uri.EscapeDataString(ToDeterministicUuid(uid)), null, null, out sc, out body);
            }
        }

        private static void SaveComparisonToSupabase(ArrayList companyIds, Dictionary<string, object> compareResult)
        {
            if (string.IsNullOrEmpty(GetSupabaseBaseUrl()) || string.IsNullOrEmpty(GetSupabaseAnonKey())) return;
            ArrayList uuidOrIds = new ArrayList();
            foreach (object idObj in companyIds)
            {
                uuidOrIds.Add(Convert.ToString(idObj));
            }
            Dictionary<string, object> row = Dict(
                "id", Guid.NewGuid().ToString(),
                "empresa_ids", uuidOrIds,
                "resultado", compareResult,
                "criado_em", DateTime.UtcNow.ToString("o")
            );
            int sc; string body;
            SupabaseHttp("POST", "/comparacoes_ia", CreateSerializer().Serialize(row), "return=minimal", out sc, out body);
        }

        // ==================== GEMINI AI INTEGRATIONS ====================

        private static void LoadDotEnv()
        {
            Dictionary<string, string> loaded = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (string.IsNullOrEmpty(_baseDir)) return;

            List<string> candidateFiles = new List<string>();
            string[] possiblePaths = new string[] {
                Path.Combine(_baseDir, ".env"),
                Path.Combine(_baseDir, Path.Combine("server", ".env")),
                Path.Combine(_baseDir, "env")
            };
            foreach (string p in possiblePaths)
            {
                if (File.Exists(p))
                {
                    candidateFiles.Add(p);
                }
                else if (Directory.Exists(p))
                {
                    try
                    {
                        foreach (string f in Directory.GetFiles(p)) candidateFiles.Add(f);
                    }
                    catch { }
                }
            }

            foreach (string file in candidateFiles)
            {
                try
                {
                    string[] lines = File.ReadAllLines(file, Encoding.UTF8);
                    foreach (string rawLine in lines)
                    {
                        string line = (rawLine ?? "").Trim();
                        if (string.IsNullOrEmpty(line) || line.StartsWith("#")) continue;
                        if (line.StartsWith("export ")) line = line.Substring(7).Trim();
                        int eq = line.IndexOf('=');
                        if (eq <= 0) continue;
                        string key = line.Substring(0, eq).Trim();
                        string val = line.Substring(eq + 1).Trim();
                        if ((val.StartsWith("\"") && val.EndsWith("\"")) || (val.StartsWith("'") && val.EndsWith("'")))
                        {
                            if (val.Length >= 2) val = val.Substring(1, val.Length - 2);
                        }
                        if (!string.IsNullOrEmpty(val)) loaded[key] = val;
                    }
                }
                catch { }
            }

            _dotEnv = loaded;
        }

        private static string ResolveEnvSetting(params string[] names)
        {
            LoadDotEnv();
            foreach (string n in names)
            {
                string envVal = Environment.GetEnvironmentVariable(n);
                if (!string.IsNullOrEmpty(envVal)) return envVal.Trim();
                string dotVal;
                if (_dotEnv.TryGetValue(n, out dotVal) && !string.IsNullOrEmpty(dotVal)) return dotVal.Trim();
            }
            return "";
        }

        private static string ResolveGeminiKey(SimpleHttpRequest req, Dictionary<string, object> body)
        {
            string hdr = req != null ? req.Header("X-Gemini-Key") : "";
            if (!string.IsNullOrEmpty(hdr)) return hdr.Trim();

            string bKey = body != null ? Str(body, "geminiApiKey") : "";
            if (!string.IsNullOrEmpty(bKey)) return bKey.Trim();

            return ResolveEnvSetting("GEMINI_API_KEY", "GOOGLE_GEMINI_API_KEY", "GOOGLE_API_KEY", "VITE_GEMINI_API_KEY");
        }

        private static bool IsValidGoogleClientId(string clientId)
        {
            if (string.IsNullOrEmpty(clientId)) return false;
            string c = clientId.Trim();
            if (c.StartsWith("GOCSPX-", StringComparison.OrdinalIgnoreCase)) return false;
            return System.Text.RegularExpressions.Regex.IsMatch(c, @"^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$");
        }

        private static void HandlePublicConfig(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            string geminiKey = ResolveEnvSetting("GEMINI_API_KEY", "GOOGLE_GEMINI_API_KEY", "GOOGLE_API_KEY", "VITE_GEMINI_API_KEY");
            string cartoKey = ResolveEnvSetting("CARTO_API_KEY", "CARTO_KEY");
            string googleClientId = ResolveEnvSetting("GOOGLE_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_ID");
            bool googleValid = IsValidGoogleClientId(googleClientId);

            bool cartoConfigured = !string.IsNullOrEmpty(cartoKey);
            string lightUrl = cartoConfigured
                ? ("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png?key=" + Uri.EscapeDataString(cartoKey))
                : "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
            string darkUrl = cartoConfigured
                ? ("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png?key=" + Uri.EscapeDataString(cartoKey))
                : "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

            SendJson(res, 200, Dict(
                "geminiConfigured", !string.IsNullOrEmpty(geminiKey),
                "cartoConfigured", cartoConfigured,
                "googleConfigured", !string.IsNullOrEmpty(googleClientId),
                "googleClientValid", googleValid,
                "googleClientId", googleValid ? googleClientId : "",
                "cartoTileLight", lightUrl,
                "cartoTileDark", darkUrl
            ));
        }

        private static void HandleCartoTileProxy(SimpleHttpRequest req, SimpleHttpResponse res, string path)
        {
            string rest = path.Substring("/api/map/tile/".Length);
            string[] parts = rest.Split(new char[] { '/' }, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length < 4)
            {
                res.StatusCode = 404;
                res.WriteBytes(new byte[0]);
                return;
            }
            string theme = parts[0] == "dark" ? "dark_all" : "light_all";
            int zi, xi, yi;
            if (!int.TryParse(parts[1], out zi) || !int.TryParse(parts[2], out xi) || !int.TryParse(parts[3].Replace(".png", ""), out yi))
            {
                res.StatusCode = 400;
                res.WriteBytes(new byte[0]);
                return;
            }
            if (zi < 0) zi = 0;
            if (zi > 18) zi = 18;

            string cacheKey = theme + "/" + zi + "/" + xi + "/" + yi;
            byte[] cached = null;
            lock (_tileLock)
            {
                _tileCache.TryGetValue(cacheKey, out cached);
            }
            if (cached != null && cached.Length > 0)
            {
                res.StatusCode = 200;
                res.ContentType = "image/png";
                res.Headers["Cache-Control"] = "public, max-age=86400";
                res.WriteBytes(cached);
                return;
            }

            string cartoKey = ResolveEnvSetting("CARTO_API_KEY", "CARTO_KEY");
            string[] subs = new string[] { "a", "b", "c", "d" };
            string sub = subs[(zi + xi + yi) & 3];
            string baseUrl = string.Format("https://{0}.basemaps.cartocdn.com/{1}/{2}/{3}/{4}.png", sub, theme, zi, xi, yi);
            string urlWithKey = !string.IsNullOrEmpty(cartoKey) ? (baseUrl + "?key=" + Uri.EscapeDataString(cartoKey)) : "";

            byte[] tileBytes = null;
            if (!string.IsNullOrEmpty(urlWithKey))
            {
                try
                {
                    using (TimeoutWebClient wc = new TimeoutWebClient(6000))
                    {
                        wc.Headers["User-Agent"] = "EmpregaMap/1.0";
                        tileBytes = wc.DownloadData(urlWithKey);
                    }
                }
                catch { }
            }

            // Se falhar ou retornar o placeholder de 2049 bytes ("API KEY REQUIRED"), usa OpenStreetMap estavel em vez de Carto sem chave
            if (tileBytes == null || tileBytes.Length == 0 || tileBytes.Length == 2049)
            {
                try
                {
                    string osmUrl = string.Format("https://tile.openstreetmap.org/{0}/{1}/{2}.png", zi, xi, yi);
                    using (TimeoutWebClient wc = new TimeoutWebClient(6000))
                    {
                        wc.Headers["User-Agent"] = "EmpregaMap/1.0";
                        tileBytes = wc.DownloadData(osmUrl);
                    }
                }
                catch { }
            }

            if (tileBytes == null || tileBytes.Length == 0)
            {
                res.StatusCode = 502;
                res.WriteBytes(new byte[0]);
                return;
            }

            lock (_tileLock)
            {
                if (_tileCache.Count > 800) _tileCache.Clear();
                _tileCache[cacheKey] = tileBytes;
            }

            res.StatusCode = 200;
            res.ContentType = "image/png";
            res.Headers["Cache-Control"] = "public, max-age=86400";
            res.WriteBytes(tileBytes);
        }

        private static void HandleAiStatus(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            string hdr = req != null ? req.Header("X-Gemini-Key") : "";
            LoadDotEnv();
            string envKey = "";
            string[] names = new string[] { "GEMINI_API_KEY", "GOOGLE_GEMINI_API_KEY", "GOOGLE_API_KEY", "VITE_GEMINI_API_KEY" };
            foreach (string n in names)
            {
                string ev = Environment.GetEnvironmentVariable(n);
                if (!string.IsNullOrEmpty(ev)) { envKey = ev.Trim(); break; }
                string dv;
                if (_dotEnv.TryGetValue(n, out dv) && !string.IsNullOrEmpty(dv)) { envKey = dv.Trim(); break; }
            }

            bool configured = !string.IsNullOrEmpty(hdr) || !string.IsNullOrEmpty(envKey);
            string source = !string.IsNullOrEmpty(envKey) ? "env" : (!string.IsNullOrEmpty(hdr) ? "client" : "fallback");
            SendJson(res, 200, Dict("configured", configured, "source", source, "envLoaded", !string.IsNullOrEmpty(envKey)));
        }

        private static void HandleAiCompare(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> body = ReadJsonBody(req);
            ArrayList ids = body.ContainsKey("companyIds") && body["companyIds"] is ArrayList ? (ArrayList)body["companyIds"] : new ArrayList();
            double userLat = Num(body, "userLat", -5.0892);
            double userLng = Num(body, "userLng", -42.8016);
            string geminiKey = ResolveGeminiKey(req, body);

            ArrayList selected = new ArrayList();
            lock (_dbLock)
            {
                foreach (object idObj in ids)
                {
                    Dictionary<string, object> c = FindCompanyById(Convert.ToString(idObj));
                    if (c != null) selected.Add(c);
                }
            }

            if (selected.Count < 2)
            {
                SendJson(res, 400, Dict("error", "Selecione 2 ou 3 empresas para comparar."));
                return;
            }

            // Build structured financial + commute breakdown for each option
            ArrayList metrics = new ArrayList();
            StringBuilder promptBuilder = new StringBuilder();
            promptBuilder.AppendLine("Voce e o Consultor de Carreira e Custo-Beneficio Liquido do EmpregaMap (Teresina/PI).");
            promptBuilder.AppendLine("Compare as empresas abaixo considerando salario bruto, valor/hora, beneficios (VA, Plano de Saude, VT, Home Office), escala e tempo de deslocamento a partir da residencia do candidato. Responda em portugues claro, estruturado com: 1) Vencedora Geral e Por Que, 2) Comparativo de Retorno Liquido Real, 3) Impacto na Qualidade de Vida e Deslocamento.");

            Dictionary<string, object> bestMetric = null;
            double bestScore = -1e9;

            foreach (object co in selected)
            {
                Dictionary<string, object> c = co as Dictionary<string, object>;
                double distKm = Math.Round(HaversineKm(userLat, userLng, Num(c, "lat", -5.0892), Num(c, "lng", -42.8016)), 2);
                int busMin = (int)Math.Max(8, Math.Round(distKm * 3.8 + 10));
                int carMin = (int)Math.Max(5, Math.Round(distKm * 2.1 + 4));
                double gross = Num(c, "salaryGross", 0);
                double hr = Num(c, "hourlyRate", 0);
                Dictionary<string, object> ben = DictProp(c, "benefits");
                double va = Bool(ben, "va", false) ? Num(ben, "vaAmount", 300) : 0;
                bool hasHealth = Bool(ben, "healthPlan", false);
                bool hasVt = Bool(ben, "vt", false);
                bool hasHomeOffice = Bool(ben, "homeOffice", false);
                string schedule = Str(c, "schedule");

                double healthVal = hasHealth ? 380.0 : 0.0;
                double vtNetGain = hasVt ? 180.0 : -180.0;
                double commutePenalty = hasHomeOffice ? (busMin * 0.4) : (busMin * 2.0); // daily round-trip proxy
                double monthlyPackage = gross + va + healthVal + (hasVt ? 180 : 0);
                double qolScore = monthlyPackage - (commutePenalty * 12) + (schedule == "5x2" ? 450 : (schedule == "12x36" ? 200 : -250)) + (hasHomeOffice ? 500 : 0);

                Dictionary<string, object> m = Dict(
                    "companyId", Str(c, "id"),
                    "name", Str(c, "name"),
                    "neighborhood", Str(c, "neighborhood"),
                    "salaryGross", gross,
                    "hourlyRate", hr,
                    "vaAmount", va,
                    "estimatedTotalPackage", Math.Round(monthlyPackage, 2),
                    "distanceKm", distKm,
                    "busMinutesOneWay", busMin,
                    "carMinutesOneWay", carMin,
                    "schedule", schedule,
                    "hasHealth", hasHealth,
                    "hasVt", hasVt,
                    "hasHomeOffice", hasHomeOffice,
                    "compositeScore", Math.Round(qolScore, 1)
                );
                metrics.Add(m);

                if (qolScore > bestScore)
                {
                    bestScore = qolScore;
                    bestMetric = m;
                }

                promptBuilder.AppendLine(string.Format(
                    "- {0} ({1}): Salario Bruto R$ {2:F2}, Valor/Hora R$ {3:F2}/h, Escala {4} ({5}h/sem), VA R$ {6:F2}, Saude: {7}, VT: {8}, Home Office: {9}, Distancia {10:F2} km (~{11} min onibus / {12} min carro).",
                    Str(c, "name"), Str(c, "neighborhood"), gross, hr, schedule, Num(c, "weeklyHours", 44),
                    va, hasHealth ? "Sim" : "Nao", hasVt ? "Sim" : "Nao", hasHomeOffice ? "Sim" : "Nao",
                    distKm, busMin, carMin
                ));
            }

            string aiText = null;
            string provider = "local-fallback";
            if (!string.IsNullOrEmpty(geminiKey))
            {
                aiText = CallGeminiApi(geminiKey, promptBuilder.ToString());
                if (!string.IsNullOrEmpty(aiText)) provider = "gemini-api";
            }

            if (string.IsNullOrEmpty(aiText))
            {
                aiText = BuildLocalComparisonVerdict(metrics, bestMetric);
            }

            Dictionary<string, object> compareResult = Dict(
                "provider", provider,
                "winnerCompanyId", bestMetric != null ? Str(bestMetric, "companyId") : "",
                "winnerName", bestMetric != null ? Str(bestMetric, "name") : "",
                "metrics", metrics,
                "analysis", aiText
            );

            ThreadPool.QueueUserWorkItem(delegate(object st)
            {
                SaveComparisonToSupabase(ids, compareResult);
            });

            SendJson(res, 200, compareResult);
        }

        private static void HandleAiAuditEndpoint(SimpleHttpRequest req, SimpleHttpResponse res)
        {
            Dictionary<string, object> body = ReadJsonBody(req);
            string kind = Str(body, "type");
            string text = Str(body, "text");
            double salary = Num(body, "salary", 0);
            string geminiKey = ResolveGeminiKey(req, body);
            Dictionary<string, object> audit = RunPrePublicationAudit(kind, text, salary, geminiKey);
            SendJson(res, 200, audit);
        }

        private static Dictionary<string, object> RunPrePublicationAudit(string kind, string content, double salary, string geminiKey)
        {
            ArrayList flags = new ArrayList();
            bool hasCpfOrPhone = System.Text.RegularExpressions.Regex.IsMatch(content ?? "", @"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b");
            bool hasSpam = (content ?? "").ToLowerInvariant().Contains("ganhe dinheiro facil") || (content ?? "").ToLowerInvariant().Contains("http://bit.ly");
            bool salaryCoherent = salary <= 0 || (salary >= 1320 && salary <= 45000);

            if (hasCpfOrPhone) flags.Add("Possivel dado pessoal sensivel (CPF) detectado para anonimizacao.");
            if (hasSpam) flags.Add("Padrao de spam ou link suspeito detectado.");
            if (!salaryCoherent) flags.Add("Salario informado fora da faixa coerente regional (requer revisao manual).");

            string provider = "local-guardrail";
            string aiSummary = flags.Count == 0
                ? "Conteudo coerente, sem spam e em conformidade com a LGPD (sem exposicao de dados pessoais)."
                : string.Join(" ", (string[])flags.ToArray(typeof(string)));

            if (!string.IsNullOrEmpty(geminiKey))
            {
                string prompt = "Atue como auditor de moderacao LGPD do EmpregaMap. Avalie em no maximo 3 linhas se este cadastro/avaliacao (" + kind + ") possui coerencia salarial, ausencia de spam e nao expoe CPF/telefone pessoal indevido. Texto: " + content;
                string gResp = CallGeminiApi(geminiKey, prompt);
                if (!string.IsNullOrEmpty(gResp))
                {
                    aiSummary = gResp;
                    provider = "gemini-api";
                }
            }

            return Dict(
                "passed", flags.Count == 0,
                "score", flags.Count == 0 ? 96 : 58,
                "flags", flags,
                "summary", aiSummary,
                "provider", provider,
                "checkedAt", DateTime.UtcNow.ToString("o")
            );
        }

        private static string CallGeminiApi(string apiKey, string prompt)
        {
            string[] models = new string[] { "gemini-flash-lite-latest", "gemini-flash-latest" };
            Dictionary<string, object> payload = Dict(
                "contents", new ArrayList(new object[] {
                    Dict("parts", new ArrayList(new object[] {
                        Dict("text", prompt)
                    }))
                }),
                "generationConfig", Dict(
                    "maxOutputTokens", 450,
                    "temperature", 0.3
                )
            );
            string jsonBody = CreateSerializer().Serialize(payload);

            foreach (string model in models)
            {
                try
                {
                    string url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + Uri.EscapeDataString(apiKey.Trim());
                    using (TimeoutWebClient wc = new TimeoutWebClient(3800))
                    {
                        wc.Encoding = Encoding.UTF8;
                        wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                        string resp = wc.UploadString(url, "POST", jsonBody);
                        Dictionary<string, object> parsed = CreateSerializer().Deserialize<Dictionary<string, object>>(resp);
                        ArrayList candidates = ListProp(parsed, "candidates");
                        if (candidates.Count > 0)
                        {
                            Dictionary<string, object> c0 = candidates[0] as Dictionary<string, object>;
                            Dictionary<string, object> content = DictProp(c0, "content");
                            ArrayList parts = ListProp(content, "parts");
                            if (parts.Count > 0)
                            {
                                Dictionary<string, object> p0 = parts[0] as Dictionary<string, object>;
                                string txt = Str(p0, "text");
                                if (!string.IsNullOrEmpty(txt)) return txt;
                            }
                        }
                    }
                }
                catch (Exception ex)
                {
                    Console.WriteLine("Gemini model " + model + " fallback: " + ex.Message);
                }
            }
            return null;
        }

        private static string BuildLocalComparisonVerdict(ArrayList metrics, Dictionary<string, object> best)
        {
            if (best == null) return "Nao foi possivel gerar analise.";
            StringBuilder sb = new StringBuilder();
            sb.AppendLine(string.Format("### Veredito do Consultor EmpregaMap: **{0}** lidera em retorno liquido e qualidade de vida", Str(best, "name")));
            sb.AppendLine();
            sb.AppendLine(string.Format(
                "Cruzando salario bruto (**R$ {0:N2}**), valor/hora (**R$ {1:N2}/h**), pacote estimado com beneficios (**R$ {2:N2}/mes**), escala **{3}** e deslocamento da sua residencia (**{4:F1} km**, ~**{5} min** de onibus), a **{6}** entrega o melhor equilibrio financeiro e de tempo livre.",
                Num(best, "salaryGross", 0), Num(best, "hourlyRate", 0), Num(best, "estimatedTotalPackage", 0),
                Str(best, "schedule"), Num(best, "distanceKm", 0), (int)Num(best, "busMinutesOneWay", 0), Str(best, "name")
            ));
            sb.AppendLine();
            sb.AppendLine("#### Detalhamento Comparativo");
            foreach (object mo in metrics)
            {
                Dictionary<string, object> m = mo as Dictionary<string, object>;
                int weeklyCommuteHours = (int)Math.Round(Num(m, "busMinutesOneWay", 0) * 2.0 * (Str(m, "schedule") == "6x1" ? 6 : 5) / 60.0);
                sb.AppendLine(string.Format(
                    "- **{0} ({1}):** Pacote total estimado **R$ {2:N2}/mes** | Valor/hora **R$ {3:N2}/h** | Deslocamento semanal estimado de **~{4}h/semana** de onibus ({5:F1} km/trecho) | Escala **{6}** | Home Office: **{7}** | Plano de Saude: **{8}**.",
                    Str(m, "name"), Str(m, "neighborhood"), Num(m, "estimatedTotalPackage", 0), Num(m, "hourlyRate", 0),
                    weeklyCommuteHours, Num(m, "distanceKm", 0), Str(m, "schedule"),
                    Bool(m, "hasHomeOffice", false) ? "Sim" : "Nao",
                    Bool(m, "hasHealth", false) ? "Sim" : "Nao"
                ));
            }
            return sb.ToString();
        }

        // ==================== SEED & PERSISTENCE ====================

        private static void LoadOrSeedDatabase()
        {
            lock (_dbLock)
            {
                if (File.Exists(_dataPath))
                {
                    try
                    {
                        string raw = File.ReadAllText(_dataPath, Encoding.UTF8);
                        _db = CreateSerializer().Deserialize<Dictionary<string, object>>(raw);
                        if (_db != null && _db.ContainsKey("companies") && _db.ContainsKey("users"))
                        {
                            return;
                        }
                    }
                    catch { }
                }

                _db = BuildSeedDatabase();
                SaveDatabase();
            }
        }

        private static void SaveDatabase()
        {
            string json = CreateSerializer().Serialize(_db);
            string tmp = _dataPath + ".tmp";
            File.WriteAllText(tmp, json, Encoding.UTF8);
            if (File.Exists(_dataPath)) File.Delete(_dataPath);
            File.Move(tmp, _dataPath);
        }

        private static Dictionary<string, object> BuildSeedDatabase()
        {
            string now = DateTime.UtcNow.ToString("o");
            ArrayList users = new ArrayList();

            // 1. HR / Company test user
            string s1 = GenerateSalt();
            Dictionary<string, object> uHr = CreateDefaultUser("usr-hr-01", "rh@techpiaui.com.br", "Marina Cavalcante (RH TechPiauí)", "company", "email", "");
            uHr["passwordSalt"] = s1;
            uHr["passwordHash"] = HashPassword("Empresa@2026", s1);
            uHr["companyId"] = "comp-01";
            uHr["phoneWhatsapp"] = "(86) 99912-4400";
            uHr["bio"] = "Gerente de Gente & Cultura na TechPiauí Soluções Digitais.";
            uHr["cep"] = "64049-650";
            uHr["street"] = "Av. Homero Castelo Branco";
            uHr["number"] = "1420";
            uHr["neighborhood"] = "Ininga";
            uHr["lat"] = -5.0668;
            uHr["lng"] = -42.7872;
            uHr["needsLocationOnboarding"] = false;
            uHr["termsAcceptedAt"] = now;
            uHr["lgpdAcceptedAt"] = now;
            users.Add(uHr);

            // 2. Candidate test user
            string s2 = GenerateSalt();
            Dictionary<string, object> uCand = CreateDefaultUser("usr-cand-01", "candidato@empregamap.com.br", "Lucas Andrade", "candidate", "email", "");
            uCand["passwordSalt"] = s2;
            uCand["passwordHash"] = HashPassword("Candidato@2026", s2);
            uCand["socialName"] = "Lucas Andrade";
            uCand["birthDate"] = "1997-05-14";
            uCand["age"] = 29;
            uCand["genderPronouns"] = "Ele/Dele";
            uCand["phoneWhatsapp"] = "(86) 99841-2290";
            uCand["bio"] = "Analista de Suporte e Operações com 4 anos de experiência em sistemas ERP, atendimento e logística em Teresina.";
            uCand["cep"] = "64049-510";
            uCand["street"] = "Rua Jornalista Dondon";
            uCand["number"] = "640";
            uCand["neighborhood"] = "Fátima";
            uCand["city"] = "Teresina";
            uCand["state"] = "PI";
            uCand["lat"] = -5.0756;
            uCand["lng"] = -42.7924;
            uCand["careerArea"] = "Tecnologia & Operações";
            uCand["targetSalary"] = 2800;
            uCand["alertRadiusKm"] = 8;
            uCand["resumeName"] = "Curriculo_Lucas_Andrade_2026.pdf";
            uCand["resumeSummary"] = "Formado em Sistemas de Informação (UFPI). Experiência em suporte N2, SQL, Power BI e gestão de indicadores.";
            uCand["needsLocationOnboarding"] = false;
            uCand["termsAcceptedAt"] = now;
            uCand["lgpdAcceptedAt"] = now;
            users.Add(uCand);

            // 3. Admin / Moderator test user
            string s3 = GenerateSalt();
            Dictionary<string, object> uAdmin = CreateDefaultUser("usr-admin-01", "admin@empregamap.com.br", "Rafael Moura (Moderador)", "admin", "email", "");
            uAdmin["passwordSalt"] = s3;
            uAdmin["passwordHash"] = HashPassword("Admin@2026", s3);
            uAdmin["phoneWhatsapp"] = "(86) 99400-1010";
            uAdmin["bio"] = "Moderador de Integridade Salarial, Verificação 48h e DPO LGPD.";
            uAdmin["cep"] = "64000-040";
            uAdmin["street"] = "Av. Frei Serafim";
            uAdmin["number"] = "1800";
            uAdmin["neighborhood"] = "Centro";
            uAdmin["lat"] = -5.0892;
            uAdmin["lng"] = -42.8016;
            uAdmin["needsLocationOnboarding"] = false;
            uAdmin["termsAcceptedAt"] = now;
            uAdmin["lgpdAcceptedAt"] = now;
            users.Add(uAdmin);

            // 15 Realistic Teresina / Piauí Companies + 1 Pending 48h item
            ArrayList companies = new ArrayList();
            companies.Add(MakeCompany("comp-01", "TechPiauí Soluções Digitais", "34.112.900/0001-18", "Tecnologia & Software", "TP", "#0F4C81", "Ininga", "Av. Homero Castelo Branco, 1420", "64049-650", -5.0668, -42.7872, true, 3, 4800, 40, "5x2", "rh_confirmed", false, "", false, "", true, 950, true, "Unimed Integral sem coparticipação", true, "Auxílio Mobilidade R$ 220", true, "Híbrido (3x semana remoto)", 4.6, 4.7, "Colaborativo e orientado a entregas", "Equipe enxuta, setup moderno e transparência total em faixas salariais.", new string[] { "401 - Ininga/Centro", "505 - Zoobotânico", "04 - Circular" }, "5586999124400", "rh@techpiaui.com.br", "approved", "usr-hr-01", new object[] {
                Dict("title", "Desenvolvedor(a) Full-Stack Pleno", "department", "Engenharia", "vacancies", 2, "salaryGross", 4800, "hourlyRate", 27.71, "schedule", "5x2", "weeklyHours", 40),
                Dict("title", "Analista de Dados & BI", "department", "Dados", "vacancies", 1, "salaryGross", 4400, "hourlyRate", 25.40, "schedule", "5x2", "weeklyHours", 40)
            }));

            companies.Add(MakeCompany("comp-02", "Hospital São Lucas do Piauí", "12.445.800/0001-55", "Saúde & Hospitalar", "SL", "#0D9488", "Centro", "Rua Simplício Mendes, 920", "64000-110", -5.0875, -42.8112, true, 4, 3600, 36, "12x36", "rh_confirmed", true, "+20% Adicional Noturno (22h-05h)", true, "+20% Insalubridade Grau Médio", true, 680, true, "Plano Hospitalar Próprio", true, "Vale-Transporte Integral", false, "Presencial (Plantão)", 4.1, 4.3, "Intenso, protocolos claros", "Escala 12x36 organizada, pagamento em dia e adicional noturno e insalubridade respeitados.", new string[] { "104 - Cabral/Centro", "202 - Mocambinho", "05 - Circular" }, "5586999012200", "selecao@saolucaspi.com.br", "approved", "", new object[] {
                Dict("title", "Técnico(a) de Enfermagem UTI", "department", "Assistencial", "vacancies", 3, "salaryGross", 3100, "hourlyRate", 19.89, "schedule", "12x36", "weeklyHours", 36),
                Dict("title", "Enfermeiro(a) Plantonista", "department", "Assistencial", "vacancies", 1, "salaryGross", 4500, "hourlyRate", 28.87, "schedule", "12x36", "weeklyHours", 36)
            }));

            companies.Add(MakeCompany("comp-03", "Grupo Carvalho Logística & CD", "06.821.300/0001-90", "Logística & Distribuição", "GC", "#B45309", "Distrito Industrial", "Rod. BR-316, Km 07 - Polo Industrial", "64026-000", -5.1462, -42.7795, true, 6, 2450, 44, "6x1", "collaborative_verified", true, "+20% no 3º Turno (23h-06h)", false, "", true, 620, true, "Plano Saúde Coparticipativo", true, "Fretado + VT", false, "Presencial Operacional", 3.6, 3.8, "Ritmo acelerado por metas", "Refeitório próprio no CD, ônibus fretado saindo da Praça da Bandeira e hora extra paga.", new string[] { "602 - Distrito Industrial", "706 - BR-316 Sul", "610 - Parque Sul" }, "5586998203311", "vagas@grupocarvalho.com.br", "approved", "", new object[] {
                Dict("title", "Operador(a) de Empilhadeira", "department", "Logística", "vacancies", 4, "salaryGross", 2450, "hourlyRate", 12.86, "schedule", "6x1", "weeklyHours", 44),
                Dict("title", "Conferente Noturno", "department", "Expedição", "vacancies", 2, "salaryGross", 2250, "hourlyRate", 11.81, "schedule", "6x1", "weeklyHours", 44)
            }));

            companies.Add(MakeCompany("comp-04", "Nordeste Hub Financeiro", "07.237.373/0001-20", "Finanças & Serviços", "NH", "#1D4ED8", "Jóquei", "Av. João XXIII, 2450", "64049-010", -5.0764, -42.7808, true, 2, 5200, 36, "5x2", "rh_confirmed", false, "", false, "", true, 1380, true, "Plano Nacional Ouro + Odonto", true, "VT ou Vale-Combustível", true, "Híbrido (2x presencial)", 4.5, 4.8, "Estruturado e previsível", "Excelente pacote de benefícios, jornada de 36h semanais e ambiente climatizado no Jóquei.", new string[] { "501 - São Cristóvão", "401 - Ininga", "505 - Zoobotânico" }, "5586995118899", "talentos@nordestehub.com.br", "approved", "", new object[] {
                Dict("title", "Analista de Crédito Corporativo", "department", "Crédito", "vacancies", 2, "salaryGross", 5200, "hourlyRate", 33.36, "schedule", "5x2", "weeklyHours", 36)
            }));

            companies.Add(MakeCompany("comp-05", "Atacadão Dirceu Comércio", "75.315.333/0001-09", "Varejo Alimentar", "AD", "#DC2626", "Dirceu", "Av. Joaquim Nelson, 3100", "64077-050", -5.1072, -42.7485, true, 8, 1680, 44, "6x1", "collaborative_verified", false, "", true, "+10% Câmera Fria (setor açougue)", true, 280, false, "Não possui plano médico", true, "Vale-Transporte (desconto 6%)", false, "100% Presencial", 2.9, 3.2, "Alto volume de clientes", "Escala 6x1 com folgas rotativas. Bom acesso de ônibus na Av. Joaquim Nelson, porém salário próximo ao piso.", new string[] { "506 - Dirceu/Centro", "510 - Itararé", "702 - Sudeste" }, "5586994127700", "rh.dirceu@atacadaopi.com.br", "approved", "", new object[] {
                Dict("title", "Operador(a) de Caixa", "department", "Frente de Loja", "vacancies", 5, "salaryGross", 1620, "hourlyRate", 8.50, "schedule", "6x1", "weeklyHours", 44),
                Dict("title", "Repositor(a) de Hortifruti", "department", "Loja", "vacancies", 3, "salaryGross", 1680, "hourlyRate", 8.82, "schedule", "6x1", "weeklyHours", 44)
            }));

            companies.Add(MakeCompany("comp-06", "Clínica MedFátima Diagnósticos", "18.902.111/0001-40", "Saúde & Exames", "MF", "#0F4C81", "Fátima", "Av. Nossa Senhora de Fátima, 1180", "64048-180", -5.0725, -42.7905, true, 2, 3900, 40, "5x2", "rh_confirmed", false, "", true, "+20% Insalubridade (Radiologia/Lab)", true, 750, true, "Plano Saúde + Odonto", true, "Vale-Transporte Integral", false, "Presencial", 4.4, 4.6, "Calmo e organizado", "Sábados livres na maioria das áreas administrativas, clínica bem localizada na Zona Leste.", new string[] { "401 - Ininga", "402 - Fátima", "04 - Circular" }, "5586999335544", "rh@medfatima.com.br", "approved", "", new object[] {
                Dict("title", "Biomédico(a) Analista Clínico", "department", "Laboratório", "vacancies", 2, "salaryGross", 3900, "hourlyRate", 22.52, "schedule", "5x2", "weeklyHours", 40)
            }));

            companies.Add(MakeCompany("comp-07", "Teresina Solar Energia", "29.401.777/0001-03", "Energia Renovável", "TS", "#D97706", "Zona Sul", "Av. Pref. Wall Ferraz, 4420", "64019-600", -5.1268, -42.7942, true, 3, 2950, 44, "5x2", "rh_confirmed", false, "", true, "+30% Periculosidade (Equipe Campo)", true, 600, true, "Plano Saúde Regional", true, "VT ou Auxílio Combustível", false, "Presencial / Campo", 4.0, 4.1, "Dinâmico, trabalho externo", "Equipe técnica de instalação solar com EPI completo, periculosidade em dia e VA competitivo.", new string[] { "601 - Parque Piauí", "603 - Promorar", "612 - Zona Sul" }, "5586998884411", "gente@teresinasolar.com.br", "approved", "", new object[] {
                Dict("title", "Técnico(a) Eletrotécnico Solar", "department", "Instalações", "vacancies", 3, "salaryGross", 2950, "hourlyRate", 15.48, "schedule", "5x2", "weeklyHours", 44)
            }));

            companies.Add(MakeCompany("comp-08", "Piauí Call & CX Center", "21.554.332/0001-66", "Atendimento & BPO", "PC", "#DC2626", "Centro", "Av. Frei Serafim, 2110", "64001-020", -5.0884, -42.8045, true, 12, 1620, 36, "6x1", "collaborative_verified", true, "+20% Turno Madrugada (22h-06h)", false, "", true, 350, true, "Plano Básico após 90 dias", true, "Vale-Transporte", false, "Presencial", 3.1, 3.5, "Metas rígidas de TMA", "Boa porta de entrada para primeiro emprego com jornada de 6h/dia, mas alta cobrança por métricas.", new string[] { "04 - Circular", "05 - Circular", "501 - Centro", "202 - Norte" }, "5586994440011", "recrutamento@piauicx.com.br", "approved", "", new object[] {
                Dict("title", "Agente de Atendimento N1 (Madrugada)", "department", "Operações", "vacancies", 8, "salaryGross", 1780, "hourlyRate", 11.42, "schedule", "turno_madrugada", "weeklyHours", 36),
                Dict("title", "Operador(a) de Telemarketing Ativo", "department", "Vendas", "vacancies", 4, "salaryGross", 1520, "hourlyRate", 9.75, "schedule", "6x1", "weeklyHours", 36)
            }));

            companies.Add(MakeCompany("comp-09", "Construtora Riverside PI", "11.330.220/0001-71", "Engenharia & Construção", "CR", "#0F4C81", "Jóquei", "Av. Raul Lopes, 1750", "64049-900", -5.0798, -42.7965, false, 0, 4200, 40, "5x2", "rh_confirmed", false, "", false, "", true, 800, true, "Plano Saúde + Seguro de Vida", true, "Vale-Transporte", true, "Híbrido (Engenharia/Projetos)", 4.3, 4.5, "Exigente mas justo", "Empresa mapeada no banco de consulta. Costuma abrir vagas semestrais para engenharia civil e orçamento.", new string[] { "401 - Ininga", "505 - Raul Lopes", "04 - Circular" }, "5586999110022", "rh@riversidepi.com.br", "approved", "", new object[] {}));

            companies.Add(MakeCompany("comp-10", "Pague Menos — Hub Logístico Sul", "06.626.253/0001-51", "Farmacêutico & Logística", "PM", "#D97706", "Zona Sul", "Av. Henry Wall de Carvalho, 5300", "64020-050", -5.1345, -42.7892, true, 5, 2380, 44, "6x1", "collaborative_verified", true, "+20% Turno Noturno", false, "", true, 480, true, "Convênio Farmácia + Plano Saúde", true, "Vale-Transporte", false, "Presencial", 3.8, 4.0, "Organizado por turnos", "Benefício de desconto em medicamentos muito elogiado pelos funcionários. Jornada 6x1.", new string[] { "602 - Distrito", "604 - Tabuleta", "706 - Sul" }, "5586998776655", "selecao.the@pmenos.com.br", "approved", "", new object[] {
                Dict("title", "Auxiliar de Separação Farmacêutica", "department", "CD Sul", "vacancies", 5, "salaryGross", 2380, "hourlyRate", 12.49, "schedule", "6x1", "weeklyHours", 44)
            }));

            companies.Add(MakeCompany("comp-11", "Instituto Educacional Ininga", "09.112.404/0001-88", "Educação & Ensino", "IE", "#0F4C81", "Ininga", "Av. Universitária, 790", "64049-494", -5.0615, -42.7938, false, 0, 3100, 40, "5x2", "collaborative_verified", false, "", false, "", true, 550, true, "Plano Saúde Coparticipação", true, "Vale-Transporte", true, "Híbrido Administrativo", 4.2, 4.4, "Acadêmico e colaborativo", "Apenas mapeada no momento. Excelente clima organizacional próximo à UFPI.", new string[] { "401 - UFPI/Centro", "404 - Ininga", "05 - Circular" }, "5586999223344", "dp@instituto.edu.br", "approved", "", new object[] {}));

            companies.Add(MakeCompany("comp-12", "Metalúrgica Industrial Sul PI", "15.774.210/0001-19", "Indústria & Manufatura", "MI", "#D97706", "Distrito Industrial", "Rua Projetada III, Lote 14 - Distrito Industrial", "64026-210", -5.1520, -42.7710, true, 4, 2850, 44, "6x1", "collaborative_verified", true, "+20% Noturno", true, "+20% Insalubridade (Solda/Ruído)", true, 500, true, "Plano Saúde Sesi/Regional", true, "Fretado da Empresa", false, "Presencial Fabril", 3.7, 3.6, "Foco em segurança do trabalho", "Fretado gratuito e adicional de insalubridade pago corretamente. Ambiente industrial.", new string[] { "602 - Distrito Industrial", "610 - Polo Industrial" }, "5586994331122", "rh@metalurgicapi.com.br", "approved", "", new object[] {
                Dict("title", "Soldador(a) Industrial MIG/MAG", "department", "Produção", "vacancies", 4, "salaryGross", 2850, "hourlyRate", 14.96, "schedule", "6x1", "weeklyHours", 44)
            }));

            companies.Add(MakeCompany("comp-13", "Fintech NordPay Piauí", "41.889.512/0001-02", "Fintech & Pagamentos", "NP", "#16A34A", "Fátima", "Rua Visconde da Parnaíba, 2600", "64049-570", -5.0702, -42.7851, true, 2, 5600, 40, "5x2", "rh_confirmed", false, "", false, "", true, 1200, true, "Plano Bradesco Saúde Nacional", true, "Auxílio Transporte/Mobilidade", true, "Home Office / Remoto Flexível", 4.8, 4.9, "Autonomia e transparência", "Maior valor/hora da região no setor de pagamentos, cultura horizontal e home office flexível.", new string[] { "401 - Ininga", "402 - Fátima", "501 - São Cristóvão" }, "5586999667788", "people@nordpay.com.br", "approved", "", new object[] {
                Dict("title", "Product Designer Pleno", "department", "Produto", "vacancies", 1, "salaryGross", 5400, "hourlyRate", 31.18, "schedule", "5x2", "weeklyHours", 40),
                Dict("title", "Engenheiro(a) Backend Node/Go", "department", "Plataforma", "vacancies", 1, "salaryGross", 6200, "hourlyRate", 35.80, "schedule", "5x2", "weeklyHours", 40)
            }));

            companies.Add(MakeCompany("comp-14", "Supermercado São Jorge Dirceu", "08.412.990/0001-33", "Varejo Supermercadista", "SJ", "#DC2626", "Dirceu", "Av. José Francisco de Almeida Neto, 1980", "64077-450", -5.1118, -42.7562, false, 0, 1650, 44, "6x1", "collaborative_verified", false, "", false, "", true, 220, false, "Sem plano de saúde", true, "Vale-Transporte", false, "Presencial", 3.0, 3.1, "Movimento constante", "Empresa apenas mapeada para referência salarial da Zona Sudeste.", new string[] { "506 - Dirceu", "507 - Renascença", "510 - Itararé" }, "5586994558899", "rh@saojorgedirceu.com.br", "approved", "", new object[] {}));

            companies.Add(MakeCompany("comp-15", "Águas de Teresina — Operações Centro", "27.143.654/0001-12", "Saneamento & Infraestrutura", "AT", "#0F4C81", "Centro", "Rua Areolino de Abreu, 1520", "64000-180", -5.0914, -42.8148, true, 3, 3750, 40, "5x2", "rh_confirmed", false, "", true, "+20% Insalubridade (Operação)", true, 880, true, "Plano Saúde + Participação Lucros", true, "Vale-Transporte", false, "Presencial / Operações", 4.2, 4.3, "Corporativo estruturado", "PPLR anual, VA forte e estabilidade contratual no Centro de Teresina.", new string[] { "04 - Circular", "104 - Centro", "601 - Sul/Centro" }, "5586999771100", "talentos@aguasdethe.com.br", "approved", "", new object[] {
                Dict("title", "Técnico(a) em Saneamento", "department", "Redes", "vacancies", 3, "salaryGross", 3750, "hourlyRate", 21.65, "schedule", "5x2", "weeklyHours", 40)
            }));

            // Pending 48h Company so Admin / B2B moderation panel has live data
            Dictionary<string, object> pendingComp = MakeCompany("comp-16", "Café & Bistrô Potycabana", "39.104.222/0001-80", "Gastronomia & Eventos", "CB", "#D97706", "Fátima", "Av. Raul Lopes, 980", "64048-100", -5.0835, -42.7978, true, 2, 2100, 44, "6x1", "collaborative_verified", true, "+20% após 22h", false, "", true, 400, false, "Sem plano de saúde", true, "VT Integral", false, "Presencial", 4.0, 4.2, "Movimentado aos fins de semana", "Aguardando validação final de 48h.", new string[] { "505 - Raul Lopes", "04 - Circular" }, "5586998119900", "contato@cafepoty.com.br", "pending_48h", "usr-hr-01", new object[] {
                Dict("title", "Barista / Atendente", "department", "Salão", "vacancies", 2, "salaryGross", 2100, "hourlyRate", 11.02, "schedule", "6x1", "weeklyHours", 44)
            });
            pendingComp["geminiAudit"] = Dict("passed", true, "score", 94, "flags", new ArrayList(), "summary", "Faixa salarial coerente com o setor em Teresina, sem spam ou CPF exposto.", "provider", "gemini-guardrail", "checkedAt", now);
            companies.Add(pendingComp);

            // Seed Reviews (anonymized!)
            ArrayList reviews = new ArrayList();
            reviews.Add(Dict("id", "rev-01", "companyId", "comp-01", "anonymousAlias", "Trabalhador Anonimo #4821", "roleTitle", "Dev Full-Stack", "salaryReported", 4800, "leadershipRating", 4.7, "structureRating", 4.8, "paceRating", "Equilibrado", "comment", "Transparencia real nos salarios e flexibilidade de horario para quem mora longe.", "moderationStatus", "approved", "createdAt", now));
            reviews.Add(Dict("id", "rev-02", "companyId", "comp-02", "anonymousAlias", "Trabalhador Anonimo #1904", "roleTitle", "Tec. Enfermagem", "salaryReported", 3100, "leadershipRating", 4.1, "structureRating", 4.4, "paceRating", "Intenso", "comment", "Adicional noturno e insalubridade pagos corretamente no contracheque.", "moderationStatus", "approved", "createdAt", now));
            reviews.Add(Dict("id", "rev-03", "companyId", "comp-05", "anonymousAlias", "Trabalhador Anonimo #7732", "roleTitle", "Caixa", "salaryReported", 1620, "leadershipRating", 2.8, "structureRating", 3.1, "paceRating", "Acelerado", "comment", "Escala 6x1 cansativa, mas transporte na porta na Av. Joaquim Nelson ajuda.", "moderationStatus", "approved", "createdAt", now));
            reviews.Add(Dict("id", "rev-04", "companyId", "comp-01", "anonymousAlias", "Trabalhador Anonimo #9910", "roleTitle", "Analista QA", "salaryReported", 4100, "leadershipRating", 4.5, "structureRating", 4.6, "paceRating", "Equilibrado", "comment", "Avaliacao enviada aguardando revisao da fila de 48h.", "moderationStatus", "pending_48h", "geminiAudit", Dict("passed", true, "score", 97, "flags", new ArrayList(), "summary", "Relato objetivo sem dados pessoais expostos.", "provider", "gemini-guardrail"), "createdAt", now));

            // Synthetic Anonymized Talent Pool in Teresina for realistic B2B Analytics
            ArrayList pool = BuildSyntheticTalentPool();

            ArrayList alerts = new ArrayList();
            alerts.Add(Dict(
                "id", "alt-01",
                "userId", "usr-cand-01",
                "title", "Vagas Zona Leste / Centro acima de R$ 2.800",
                "minSalary", 2800,
                "maxRadiusKm", 8,
                "scheduleFilter", "5x2",
                "requiredBenefits", new ArrayList(new object[] { "va", "healthPlan" }),
                "active", true,
                "createdAt", now
            ));

            return Dict(
                "users", users,
                "companies", companies,
                "reviews", reviews,
                "applications", new ArrayList(),
                "alerts", alerts,
                "anonymousTalentPool", pool,
                "passwordResets", new ArrayList()
            );
        }

        private static ArrayList BuildSyntheticTalentPool()
        {
            ArrayList list = new ArrayList();
            Random rnd = new Random(2026);
            double[][] anchors = new double[][] {
                new double[] { -5.068, -42.789 }, // Ininga
                new double[] { -5.075, -42.791 }, // Fatima
                new double[] { -5.089, -42.805 }, // Centro
                new double[] { -5.078, -42.782 }, // Joquei
                new double[] { -5.107, -42.752 }, // Dirceu
                new double[] { -5.128, -42.793 }, // Zona Sul
                new double[] { -5.145, -42.779 }  // Distrito Industrial
            };
            string[] benPool = new string[] { "va", "healthPlan", "vt", "homeOffice" };

            for (int i = 0; i < 120; i++)
            {
                double[] anchor = anchors[i % anchors.Length];
                double lat = anchor[0] + (rnd.NextDouble() - 0.5) * 0.032;
                double lng = anchor[1] + (rnd.NextDouble() - 0.5) * 0.032;
                int sal = 1800 + rnd.Next(0, 8) * 450;
                ArrayList wants = new ArrayList();
                wants.Add("va");
                if (rnd.NextDouble() > 0.25) wants.Add("healthPlan");
                if (rnd.NextDouble() > 0.35) wants.Add("vt");
                if (rnd.NextDouble() > 0.45) wants.Add("homeOffice");
                list.Add(Dict("lat", Math.Round(lat, 5), "lng", Math.Round(lng, 5), "targetSalary", sal, "desiredBenefits", wants));
            }
            return list;
        }

        private static Dictionary<string, object> MakeCompany(
            string id, string name, string cnpj, string sector, string logoText, string logoColor,
            string neighborhood, string address, string cep, double lat, double lng,
            bool hasOpenJobs, int openRolesCount, double salaryGross, double weeklyHours, string schedule,
            string seal, bool nightBonus, string nightDetail, bool hazardPay, string hazardDetail,
            bool va, double vaAmount, bool healthPlan, string healthDetail, bool vt, string vtDetail,
            bool homeOffice, string homeOfficeDetail,
            double leadership, double structure, string pace, string cultureSummary,
            string[] busLines, string whatsappRh, string hrEmail, string modStatus, string ownerUid, object[] openRoles)
        {
            double hr = Math.Round(salaryGross / (weeklyHours * 4.33), 2);
            string tier = hr >= 18.0 ? "high" : (hr >= 11.5 ? "medium" : "low");
            return Dict(
                "id", id,
                "name", name,
                "cnpj", cnpj,
                "sector", sector,
                "logoText", logoText,
                "logoColor", logoColor,
                "neighborhood", neighborhood,
                "address", address,
                "cep", cep,
                "city", "Teresina",
                "state", "PI",
                "lat", lat,
                "lng", lng,
                "hasOpenJobs", hasOpenJobs,
                "openRolesCount", openRolesCount,
                "openRoles", new ArrayList(openRoles),
                "salaryGross", salaryGross,
                "hourlyRate", hr,
                "profitabilityTier", tier,
                "verificationSeal", seal,
                "schedule", schedule,
                "weeklyHours", weeklyHours,
                "nightShiftBonus", nightBonus,
                "nightShiftDetail", nightDetail,
                "hazardPay", hazardPay,
                "hazardDetail", hazardDetail,
                "benefits", Dict(
                    "va", va, "vaAmount", vaAmount,
                    "healthPlan", healthPlan, "healthDetail", healthDetail,
                    "vt", vt, "vtDetail", vtDetail,
                    "homeOffice", homeOffice, "homeOfficeDetail", homeOfficeDetail
                ),
                "culture", Dict(
                    "leadership", leadership,
                    "structure", structure,
                    "pace", pace,
                    "summary", cultureSummary
                ),
                "busLines", new ArrayList(busLines),
                "whatsappRh", whatsappRh,
                "hrEmail", hrEmail,
                "moderationStatus", modStatus,
                "moderationLabel", modStatus == "approved" ? "Publicado Oficialmente" : "Em Analise de Verificacao (Prazo de 48h antes da publicacao oficial)",
                "ownerUserId", ownerUid,
                "submittedByUserId", ownerUid,
                "submittedAt", DateTime.UtcNow.ToString("o"),
                "reviewDeadlineAt", DateTime.UtcNow.AddHours(48).ToString("o"),
                "createdAt", DateTime.UtcNow.ToString("o")
            );
        }

        private static Dictionary<string, object> CreateDefaultUser(string id, string email, string fullName, string role, string provider, string avatar)
        {
            return Dict(
                "id", id,
                "email", email,
                "passwordSalt", "",
                "passwordHash", "",
                "authProvider", provider,
                "role", role,
                "companyId", "",
                "fullName", fullName,
                "socialName", "",
                "birthDate", "",
                "age", 0,
                "genderPronouns", "",
                "phoneWhatsapp", "",
                "bio", "",
                "avatarUrl", avatar,
                "cep", "",
                "street", "",
                "number", "",
                "neighborhood", "",
                "city", "Teresina",
                "state", "PI",
                "lat", 0.0,
                "lng", 0.0,
                "careerArea", "",
                "targetSalary", 2500,
                "alertRadiusKm", 8,
                "resumeName", "",
                "resumeSummary", "",
                "needsLocationOnboarding", true,
                "termsAcceptedAt", "",
                "lgpdAcceptedAt", "",
                "consents", Dict(
                    "gpsRealtime", false,
                    "storeResidenceAddress", true,
                    "shareResumeOnApply", true,
                    "proximityAlerts", true
                ),
                "createdAt", DateTime.UtcNow.ToString("o")
            );
        }

        // ==================== GEO & FALLBACK HELPERS ====================

        private static Dictionary<string, object> FallbackCepLookup(string cep)
        {
            if (cep.StartsWith("64049")) return Dict("logradouro", "Av. Homero Castelo Branco", "bairro", "Ininga", "localidade", "Teresina", "uf", "PI");
            if (cep.StartsWith("64048")) return Dict("logradouro", "Av. Nossa Senhora de Fátima", "bairro", "Fátima", "localidade", "Teresina", "uf", "PI");
            if (cep.StartsWith("6400")) return Dict("logradouro", "Av. Frei Serafim", "bairro", "Centro", "localidade", "Teresina", "uf", "PI");
            if (cep.StartsWith("64077")) return Dict("logradouro", "Av. Joaquim Nelson", "bairro", "Dirceu", "localidade", "Teresina", "uf", "PI");
            if (cep.StartsWith("6402")) return Dict("logradouro", "Av. Henry Wall de Carvalho", "bairro", "Zona Sul", "localidade", "Teresina", "uf", "PI");
            if (cep.StartsWith("6401")) return Dict("logradouro", "Av. Pref. Wall Ferraz", "bairro", "Zona Sul", "localidade", "Teresina", "uf", "PI");
            if (cep.StartsWith("640")) return Dict("logradouro", "Rua Area Leão", "bairro", "Centro", "localidade", "Teresina", "uf", "PI");
            if (cep.StartsWith("01")) return Dict("logradouro", "Av. Paulista", "bairro", "Bela Vista", "localidade", "São Paulo", "uf", "SP");
            return Dict("logradouro", "Via Local", "bairro", "Centro", "localidade", "Teresina", "uf", "PI");
        }

        private static double[] ResolveCoords(string bairro, string cidade, string uf, string cep)
        {
            string b = (bairro ?? "").ToLowerInvariant();
            string c = (cidade ?? "").ToLowerInvariant();
            if (c.Contains("teresina") || uf == "PI" || cep.StartsWith("640"))
            {
                if (b.Contains("ininga")) return new double[] { -5.0645, -42.7895 };
                if (b.Contains("fátima") || b.Contains("fatima")) return new double[] { -5.0738, -42.7908 };
                if (b.Contains("jóquei") || b.Contains("joquei")) return new double[] { -5.0772, -42.7825 };
                if (b.Contains("dirceu") || b.Contains("itararé") || b.Contains("itarare")) return new double[] { -5.1088, -42.7520 };
                if (b.Contains("distrito")) return new double[] { -5.1475, -42.7785 };
                if (b.Contains("sul") || b.Contains("parque") || b.Contains("promorar") || b.Contains("tabuleta")) return new double[] { -5.1285, -42.7945 };
                if (b.Contains("horto")) return new double[] { -5.0710, -42.7830 };
                if (b.Contains("são cristóvão") || b.Contains("sao cristovao")) return new double[] { -5.0745, -42.7740 };
                if (b.Contains("mocambinho")) return new double[] { -5.0390, -42.8110 };
                return new double[] { -5.0892, -42.8016 };
            }
            if (uf == "SP") return new double[] { -23.5614, -46.6559 };
            if (uf == "RJ") return new double[] { -22.9068, -43.1729 };
            if (uf == "CE") return new double[] { -3.7319, -38.5267 };
            if (uf == "MA") return new double[] { -2.5307, -44.3068 };
            return new double[] { -5.0892, -42.8016 };
        }

        private static string FormatCep(string cep)
        {
            if (cep.Length == 8) return cep.Substring(0, 5) + "-" + cep.Substring(5, 3);
            return cep;
        }

        private static double HaversineKm(double lat1, double lon1, double lat2, double lon2)
        {
            double R = 6371.0;
            double dLat = (lat2 - lat1) * Math.PI / 180.0;
            double dLon = (lon2 - lon1) * Math.PI / 180.0;
            double a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                       Math.Cos(lat1 * Math.PI / 180.0) * Math.Cos(lat2 * Math.PI / 180.0) *
                       Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
            return R * 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
        }

        // ==================== SECURITY & CRYPTO ====================

        private static bool IsStrongPassword(string p)
        {
            if (string.IsNullOrEmpty(p) || p.Length < 8) return false;
            bool upper = false, lower = false, digit = false, sym = false;
            foreach (char ch in p)
            {
                if (char.IsUpper(ch)) upper = true;
                else if (char.IsLower(ch)) lower = true;
                else if (char.IsDigit(ch)) digit = true;
                else sym = true;
            }
            return upper && lower && digit && sym;
        }

        private static string GenerateSalt()
        {
            byte[] buf = new byte[16];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider()) rng.GetBytes(buf);
            return Convert.ToBase64String(buf);
        }

        private static string HashPassword(string password, string salt)
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] bytes = Encoding.UTF8.GetBytes(salt + "::" + password);
                return Convert.ToBase64String(sha.ComputeHash(bytes));
            }
        }

        private static bool VerifyPassword(string password, string salt, string hash)
        {
            return HashPassword(password, salt) == hash;
        }

        private static string IssueToken(string userId, string role)
        {
            long exp = DateTimeOffset.UtcNow.AddDays(7).ToUnixTimeSeconds();
            string payload = Convert.ToBase64String(Encoding.UTF8.GetBytes(userId + "|" + role + "|" + exp));
            using (HMACSHA256 hmac = new HMACSHA256(_hmacSecret))
            {
                string sig = Convert.ToBase64String(hmac.ComputeHash(Encoding.UTF8.GetBytes(payload)));
                return payload + "." + sig;
            }
        }

        private static Dictionary<string, object> Authenticate(SimpleHttpRequest req)
        {
            string auth = req.Header("Authorization");
            if (string.IsNullOrEmpty(auth) || !auth.StartsWith("Bearer ")) return null;
            string token = auth.Substring("Bearer ".Length).Trim();
            string[] parts = token.Split('.');
            if (parts.Length != 2) return null;

            using (HMACSHA256 hmac = new HMACSHA256(_hmacSecret))
            {
                string expectedSig = Convert.ToBase64String(hmac.ComputeHash(Encoding.UTF8.GetBytes(parts[0])));
                if (expectedSig != parts[1]) return null;
            }

            try
            {
                string decoded = Encoding.UTF8.GetString(Convert.FromBase64String(parts[0]));
                string[] fields = decoded.Split('|');
                if (fields.Length < 3) return null;
                long exp = long.Parse(fields[2]);
                if (DateTimeOffset.UtcNow.ToUnixTimeSeconds() > exp) return null;

                lock (_dbLock)
                {
                    return FindUserById(fields[0]);
                }
            }
            catch
            {
                return null;
            }
        }

        private static Dictionary<string, object> SanitizeUser(Dictionary<string, object> u)
        {
            Dictionary<string, object> copy = CloneDict(u);
            copy.Remove("passwordHash");
            copy.Remove("passwordSalt");
            return copy;
        }

        // ==================== UTILITIES ====================

        private static Dictionary<string, object> FindUserById(string uid)
        {
            foreach (object o in ListProp(_db, "users"))
            {
                Dictionary<string, object> u = o as Dictionary<string, object>;
                if (u != null && Str(u, "id") == uid) return u;
            }
            return null;
        }

        private static Dictionary<string, object> FindCompanyById(string cid)
        {
            foreach (object o in ListProp(_db, "companies"))
            {
                Dictionary<string, object> c = o as Dictionary<string, object>;
                if (c != null && Str(c, "id") == cid) return c;
            }
            return null;
        }

        private static string MakeInitials(string name)
        {
            string[] parts = (name ?? "EM").Split(new char[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 1) return parts[0].Substring(0, Math.Min(2, parts[0].Length)).ToUpperInvariant();
            return (parts[0].Substring(0, 1) + parts[1].Substring(0, 1)).ToUpperInvariant();
        }

        private static Dictionary<string, object> ReadJsonBody(SimpleHttpRequest req)
        {
            string raw = req.Body;
            if (string.IsNullOrWhiteSpace(raw)) return new Dictionary<string, object>();
            Dictionary<string, object> d = CreateSerializer().Deserialize<Dictionary<string, object>>(raw);
            return d ?? new Dictionary<string, object>();
        }

        private static void SendJson(SimpleHttpResponse res, int statusCode, object obj)
        {
            string json = CreateSerializer().Serialize(obj);
            byte[] bytes = Encoding.UTF8.GetBytes(json);
            res.StatusCode = statusCode;
            res.ContentType = "application/json; charset=utf-8";
            res.WriteBytes(bytes);
        }

        private static Dictionary<string, object> Dict(params object[] kv)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            for (int i = 0; i + 1 < kv.Length; i += 2)
            {
                d[Convert.ToString(kv[i])] = kv[i + 1];
            }
            return d;
        }

        private static Dictionary<string, object> CloneDict(Dictionary<string, object> src)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            foreach (KeyValuePair<string, object> kv in src) d[kv.Key] = kv.Value;
            return d;
        }

        private static string Str(Dictionary<string, object> d, string k)
        {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return "";
            return Convert.ToString(d[k]);
        }

        private static double Num(Dictionary<string, object> d, string k, double defVal)
        {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return defVal;
            double v;
            if (double.TryParse(Convert.ToString(d[k], CultureInfo.InvariantCulture), NumberStyles.Any, CultureInfo.InvariantCulture, out v))
                return v;
            return defVal;
        }

        private static bool Bool(Dictionary<string, object> d, string k, bool defVal)
        {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return defVal;
            bool b;
            if (bool.TryParse(Convert.ToString(d[k]), out b)) return b;
            return defVal;
        }

        private static ArrayList ListProp(Dictionary<string, object> d, string k)
        {
            if (d != null && d.ContainsKey(k) && d[k] is ArrayList) return (ArrayList)d[k];
            return new ArrayList();
        }

        private static Dictionary<string, object> DictProp(Dictionary<string, object> d, string k)
        {
            if (d != null && d.ContainsKey(k) && d[k] is Dictionary<string, object>) return (Dictionary<string, object>)d[k];
            return new Dictionary<string, object>();
        }
    }
}
