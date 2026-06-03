import { useState, useEffect, useCallback } from "react";
import { db, auth, storage } from "./firebase";
import {
  collection, doc, setDoc, onSnapshot,
  deleteDoc, query, orderBy, serverTimestamp,
} from "firebase/firestore";
import {
  signInWithEmailAndPassword, signOut, onAuthStateChanged,
} from "firebase/auth";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";

const CONTRIBUTION = 200;
const MEMBER_COLORS = [
  "#FF6B6B","#4ECDC4","#FFE66D","#A8E6CF",
  "#FF8B94","#B4A7D6","#87CEEB","#DDA0DD",
  "#F4A460","#98FB98","#FFA07A","#20B2AA",
];

const getInitials = (name) =>
  name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);

const getMondayOfWeek = (offsetWeeks = 0) => {
  const d = new Date();
  const day = d.getDay();
  const TARGET_DAY = 1;
  const diff = day === TARGET_DAY ? 0 : (TARGET_DAY - day + 7) % 7 || -7;
  d.setDate(d.getDate() + diff + offsetWeeks * 7);
  d.setHours(0, 0, 0, 0);
  return d;
};

const formatDate = (ts) => {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

const daysUntilMonday = () => {
  const day = new Date().getDay();
  return day === 1 ? 0 : day === 0 ? 1 : 8 - day;
};

function Spinner({ text = "Loading…" }) {
  return (
    <div style={{ minHeight:"100vh", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", background:"#0F0E17", color:"#FFFFFE", gap:16, fontFamily:"'Nunito','Segoe UI',sans-serif" }}>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <div style={{ width:48, height:48, borderRadius:"50%", border:"3px solid rgba(255,107,107,0.2)", borderTop:"3px solid #FF6B6B", animation:"spin 0.8s linear infinite" }} />
      <p style={{ fontSize:14, color:"#a7a9be", fontWeight:700 }}>{text}</p>
    </div>
  );
}

function LoginScreen({ onLogin, onCancel, error, loading }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.85)", display:"flex", alignItems:"flex-end", zIndex:9999, fontFamily:"'Nunito','Segoe UI',sans-serif" }}>
      <div style={{ background:"#1a1a2e", borderRadius:"20px 20px 0 0", padding:"28px 20px 44px", width:"100%", border:"1px solid rgba(255,255,255,0.1)" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6 }}>
          <h3 style={{ fontWeight:900, fontSize:20, color:"#FFFFFE" }}>👑 Admin Login</h3>
          <button onClick={onCancel} style={{ background:"rgba(255,255,255,0.08)", border:"none", borderRadius:10, padding:"6px 12px", cursor:"pointer", color:"#a7a9be", fontSize:13, fontWeight:700 }}>Cancel</button>
        </div>
        <p style={{ color:"#a7a9be", fontSize:12, marginBottom:20 }}>Only the group admin can log in here</p>
        <input value={email} onChange={(e)=>setEmail(e.target.value)} placeholder="Admin Email" type="email"
          style={{ width:"100%", padding:"14px 16px", borderRadius:12, border:"1px solid rgba(255,255,255,0.15)", background:"rgba(255,255,255,0.06)", color:"white", fontSize:14, marginBottom:12, outline:"none", fontFamily:"inherit" }} />
        <input value={password} onChange={(e)=>setPassword(e.target.value)} placeholder="Password" type="password"
          style={{ width:"100%", padding:"14px 16px", borderRadius:12, border:"1px solid rgba(255,255,255,0.15)", background:"rgba(255,255,255,0.06)", color:"white", fontSize:14, marginBottom:16, outline:"none", fontFamily:"inherit" }} />
        {error && <p style={{ color:"#FF6B6B", fontSize:12, fontWeight:700, marginBottom:12, textAlign:"center" }}>{error}</p>}
        <button disabled={loading||!email||!password} onClick={()=>onLogin(email,password)}
          style={{ width:"100%", padding:16, background:"linear-gradient(135deg,#FF6B6B,#FF8E53)", border:"none", borderRadius:12, color:"white", fontFamily:"inherit", fontWeight:800, fontSize:15, cursor:"pointer", opacity:loading?0.6:1 }}>
          {loading ? "Signing in…" : "Sign In as Admin"}
        </button>
      </div>
    </div>
  );
}

export default function SusuApp() {
  const [screen, setScreen]               = useState("home");
  const [members, setMembers]             = useState([]);
  const [payments, setPayments]           = useState({});
  const [currentWeek, setCurrentWeek]     = useState(0);
  const [selectedMember, setSelectedMember] = useState(null);
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMember, setNewMember]         = useState({ name:"", phone:"" });
  const [notifications, setNotifications] = useState([]);
  const [toast, setToast]                 = useState(null);
  const [loading, setLoading]             = useState(true);
  const [saving, setSaving]               = useState(false);
  const [user, setUser]                   = useState(null);
  const [isAdmin, setIsAdmin]             = useState(false);
  const [authReady, setAuthReady]         = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginError, setLoginError]       = useState("");
  const [loginLoading, setLoginLoading]   = useState(false);
  const [showProofModal, setShowProofModal]   = useState(false);
  const [proofWeekIdx, setProofWeekIdx]       = useState(null);
  const [proofMemberId, setProofMemberId]     = useState(null);
  const [proofFile, setProofFile]             = useState(null);
  const [proofPreview, setProofPreview]       = useState(null);
  const [uploadingProof, setUploadingProof]   = useState(false);
  const [viewingProof, setViewingProof]       = useState(null);

  const showToast = useCallback((msg, type="success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u) {
        const roleUnsub = onSnapshot(doc(db, "roles", u.uid), (snap) => {
          setIsAdmin(snap.exists() && snap.data().role === "admin");
          setAuthReady(true);
        }, () => { setIsAdmin(false); setAuthReady(true); });
        return () => roleUnsub();
      } else {
        setIsAdmin(false);
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const q = query(collection(db, "members"), orderBy("position"));
    const unsub = onSnapshot(q, (snap) => {
      setMembers(snap.docs.map((d) => ({ id:d.id, ...d.data() })));
      setLoading(false);
    }, () => setLoading(false));
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, "payments"), (snap) => {
      const map = {};
      snap.docs.forEach((d) => { map[d.id] = d.data(); });
      setPayments(map);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const q = query(collection(db, "notifications"), orderBy("createdAt", "desc"));
    const unsub = onSnapshot(q, (snap) => {
      setNotifications(snap.docs.map((d) => ({ id:d.id, ...d.data() })));
    });
    return () => unsub();
  }, []);

  const weeks = members.map((m, i) => {
    const start = getMondayOfWeek(i);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return { week:i+1, collector:m, startDate:start, endDate:end, payout:members.length*CONTRIBUTION };
  });

  const getPayment       = (wIdx, mId) => payments[`${wIdx}_${mId}`] || null;
  const isConfirmed      = (wIdx, mId) => !!getPayment(wIdx,mId)?.confirmed;
  const paidCount        = (wIdx) => members.filter((m) => isConfirmed(wIdx, m.id)).length;
  const totalContributed = (mId) => weeks.reduce((sum,_,i) => sum+(isConfirmed(i,mId)?CONTRIBUTION:0), 0);

  const handleLogin = async (email, password) => {
    setLoginLoading(true); setLoginError("");
    try {
      await signInWithEmailAndPassword(auth, email, password);
      setShowLoginModal(false);
      showToast("Welcome, Admin! 👑");
    } catch (e) { setLoginError("Wrong email or password. Try again."); }
    setLoginLoading(false);
  };

  const handleLogout = async () => { await signOut(auth); showToast("Logged out"); };

  const confirmPayment = async (weekIdx, memberId) => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      const key = `${weekIdx}_${memberId}`;
      const existing = payments[key] || {};
      const nowConfirmed = !existing.confirmed;
      await setDoc(doc(db, "payments", key), { ...existing, weekIdx, memberId, confirmed:nowConfirmed, confirmedBy:user.uid, confirmedAt:serverTimestamp() }, { merge:true });
      const member = members.find((m) => m.id===memberId);
      showToast(nowConfirmed ? `${member?.name} confirmed ✓` : "Confirmation removed");
      if (nowConfirmed) {
        await setDoc(doc(db,"notifications",`confirm_${key}_${Date.now()}`), { text:`${member?.name} Week ${weekIdx+1} payment confirmed by admin`, type:"success", read:false, createdAt:serverTimestamp() });
      }
    } catch (e) { showToast("Error saving","error"); }
    setSaving(false);
  };

  const openProofUpload = (weekIdx, memberId) => {
    setProofWeekIdx(weekIdx); setProofMemberId(memberId);
    setProofFile(null); setProofPreview(null); setShowProofModal(true);
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setProofFile(file); setProofPreview(URL.createObjectURL(file));
  };

  const uploadProof = async () => {
    if (!proofFile) return;
    setUploadingProof(true);
    try {
      const key = `${proofWeekIdx}_${proofMemberId}`;
      const storageRef = ref(storage, `payment-proofs/${key}_${Date.now()}`);
      await uploadBytes(storageRef, proofFile);
      const url = await getDownloadURL(storageRef);
      await setDoc(doc(db,"payments",key), { weekIdx:proofWeekIdx, memberId:proofMemberId, proofUrl:url, proofUploadedAt:serverTimestamp(), confirmed:false }, { merge:true });
      const member = members.find((m) => m.id===proofMemberId);
      await setDoc(doc(db,"notifications",`proof_${key}_${Date.now()}`), { text:`${member?.name} uploaded proof for Week ${proofWeekIdx+1} — awaiting confirmation`, type:"info", read:false, createdAt:serverTimestamp() });
      showToast("Proof uploaded! Waiting for admin ✓");
      setShowProofModal(false);
    } catch (e) { showToast("Upload failed — check connection","error"); }
    setUploadingProof(false);
  };

  const addMember = async () => {
    if (!newMember.name.trim()||!isAdmin) return;
    setSaving(true);
    const id = `member_${Date.now()}`;
    const nm = { name:newMember.name.trim(), phone:newMember.phone.trim(), position:members.length+1, avatar:getInitials(newMember.name), color:MEMBER_COLORS[members.length%MEMBER_COLORS.length], joinedAt:serverTimestamp() };
    try {
      await setDoc(doc(db,"members",id), nm);
      setNewMember({ name:"", phone:"" }); setShowAddMember(false);
      showToast(`${nm.name} added!`);
      await setDoc(doc(db,"notifications",`join_${id}`), { text:`${nm.name} joined the Susu group 🎉`, type:"info", read:false, createdAt:serverTimestamp() });
    } catch (e) { showToast("Error adding member","error"); }
    setSaving(false);
  };

  const removeMember = async (memberId, memberName) => {
    if (!isAdmin) return;
    if (!window.confirm(`Remove ${memberName} from the group?`)) return;
    setSaving(true);
    try {
      await deleteDoc(doc(db,"members",memberId));
      showToast(`${memberName} removed`);
      if (screen==="memberDetail") setScreen("members");
    } catch (e) { showToast("Error removing member","error"); }
    setSaving(false);
  };

  const markNotifRead = async (id) => {
    await setDoc(doc(db,"notifications",id), { read:true }, { merge:true });
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  if (!authReady||loading) return <Spinner text="Loading Susu Group…" />;

  return (
    <div style={{ fontFamily:"'Nunito','Segoe UI',sans-serif", background:"#0F0E17", minHeight:"100vh", maxWidth:420, margin:"0 auto", position:"relative", color:"#FFFFFE" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800;900&family=Space+Grotesk:wght@500;700&display=swap');
        * { box-sizing:border-box; margin:0; padding:0; }
        ::-webkit-scrollbar { display:none; }
        input { font-family:inherit; }
        @keyframes slideUp { from { transform:translateY(20px); opacity:0; } to { transform:translateY(0); opacity:1; } }
        @keyframes fadeIn  { from { opacity:0; } to { opacity:1; } }
        @keyframes spin    { to { transform:rotate(360deg); } }
        .fade-in { animation:fadeIn 0.3s ease forwards; }
        .card { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); border-radius:16px; }
        .btn-red { background:linear-gradient(135deg,#FF6B6B,#FF8E53); border:none; color:white; border-radius:12px; font-family:inherit; font-weight:800; cursor:pointer; transition:all 0.2s; }
        .btn-red:active { transform:scale(0.97); }
        .tag { display:inline-block; padding:2px 10px; border-radius:20px; font-size:11px; font-weight:700; }
        button:disabled { opacity:0.5; cursor:not-allowed; }
      `}</style>

      {showLoginModal && <LoginScreen onLogin={handleLogin} onCancel={()=>{ setShowLoginModal(false); setLoginError(""); }} error={loginError} loading={loginLoading} />}

      {toast && (
        <div style={{ position:"fixed", top:20, left:"50%", transform:"translateX(-50%)", background:toast.type==="success"?"#4ECDC4":"#FF6B6B", color:"#0F0E17", padding:"10px 20px", borderRadius:12, fontWeight:800, fontSize:13, zIndex:9998, whiteSpace:"nowrap", animation:"slideUp 0.3s ease", boxShadow:"0 8px 24px rgba(0,0,0,0.4)" }}>
          {toast.msg}
        </div>
      )}

      {saving && (
        <div style={{ position:"fixed", top:20, right:20, background:"rgba(255,255,255,0.1)", borderRadius:10, padding:"6px 12px", fontSize:11, fontWeight:700, color:"#a7a9be", zIndex:9997 }}>Saving…</div>
      )}

      {viewingProof && (
        <div onClick={()=>setViewingProof(null)} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.92)", zIndex:9999, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
          <div style={{ position:"relative" }}>
            <img src={viewingProof} alt="Payment proof" style={{ maxWidth:"100%", maxHeight:"80vh", borderRadius:12, objectFit:"contain" }} />
            <button onClick={()=>setViewingProof(null)} style={{ position:"absolute", top:-12, right:-12, background:"#FF6B6B", border:"none", borderRadius:"50%", width:32, height:32, color:"white", fontWeight:900, cursor:"pointer", fontSize:16 }}>✕</button>
          </div>
        </div>
      )}

      {showProofModal && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.85)", display:"flex", alignItems:"flex-end", zIndex:999 }} onClick={()=>setShowProofModal(false)}>
          <div style={{ background:"#1a1a2e", borderRadius:"20px 20px 0 0", padding:"24px 20px 44px", width:"100%", border:"1px solid rgba(255,255,255,0.1)" }} onClick={(e)=>e.stopPropagation()}>
            <h3 style={{ fontWeight:900, fontSize:18, marginBottom:6 }}>Upload Payment Proof</h3>
            <p style={{ fontSize:12, color:"#a7a9be", marginBottom:20 }}>Upload a screenshot of your MoMo or bank transfer</p>
            <label style={{ display:"block", border:"2px dashed rgba(255,255,255,0.2)", borderRadius:14, padding:24, textAlign:"center", cursor:"pointer", marginBottom:16 }}>
              {proofPreview
                ? <img src={proofPreview} alt="preview" style={{ maxWidth:"100%", maxHeight:200, borderRadius:8, objectFit:"contain" }} />
                : <><div style={{ fontSize:40, marginBottom:8 }}>📸</div><p style={{ color:"#a7a9be", fontSize:13 }}>Tap to choose a screenshot or photo</p></>
              }
              <input type="file" accept="image/*" onChange={handleFileChange} style={{ display:"none" }} />
            </label>
            <button className="btn-red" disabled={!proofFile||uploadingProof} onClick={uploadProof} style={{ width:"100%", padding:16, fontSize:15 }}>
              {uploadingProof ? "Uploading…" : "Submit Proof"}
            </button>
          </div>
        </div>
      )}

      {/* HOME */}
      {screen==="home" && (
        <div className="fade-in" style={{ paddingBottom:80 }}>
          <div style={{ background:"linear-gradient(135deg,#1a1a2e,#16213e)", padding:"52px 20px 24px", borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
              <div>
                <p style={{ fontSize:12, color:isAdmin?"#FFE66D":"#a7a9be", fontWeight:700, letterSpacing:1 }}>{isAdmin?"👑 Admin View":"👥 Member View"}</p>
                <h1 style={{ fontSize:26, fontWeight:900, fontFamily:"'Space Grotesk',sans-serif", marginTop:4 }}>Susu <span style={{ color:"#FF6B6B" }}>Group</span></h1>
              </div>
              <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                {isAdmin
                  ? <button onClick={handleLogout} style={{ background:"rgba(255,107,107,0.15)", border:"1px solid rgba(255,107,107,0.3)", borderRadius:12, padding:"8px 14px", cursor:"pointer", color:"#FF6B6B", fontSize:12, fontWeight:800, fontFamily:"inherit" }}>Sign Out</button>
                  : <button onClick={()=>{ setLoginError(""); setShowLoginModal(true); }} style={{ background:"rgba(255,230,109,0.12)", border:"1px solid rgba(255,230,109,0.3)", borderRadius:12, padding:"8px 14px", cursor:"pointer", color:"#FFE66D", fontSize:12, fontWeight:800, fontFamily:"inherit" }}>👑 Admin</button>
                }
                <button onClick={()=>setScreen("notifications")} style={{ background:"rgba(255,255,255,0.08)", border:"1px solid rgba(255,255,255,0.1)", borderRadius:12, padding:"8px 12px", cursor:"pointer", color:"white", position:"relative" }}>
                  🔔
                  {unreadCount>0 && <span style={{ position:"absolute", top:-4, right:-4, background:"#FF6B6B", color:"white", borderRadius:"50%", width:16, height:16, fontSize:10, fontWeight:900, display:"flex", alignItems:"center", justifyContent:"center" }}>{unreadCount}</span>}
                </button>
              </div>
            </div>
            <div style={{ display:"flex", gap:10, marginTop:20 }}>
              {[
                { label:"Members",    value:members.length,                           icon:"👥" },
                { label:"Weekly Pot", value:`₵${members.length*CONTRIBUTION}`,        icon:"💰" },
                { label:"Week",       value:`${currentWeek+1}/${members.length||1}`,  icon:"📅" },
              ].map((s)=>(
                <div key={s.label} className="card" style={{ flex:1, padding:"12px 10px", textAlign:"center" }}>
                  <div style={{ fontSize:18 }}>{s.icon}</div>
                  <div style={{ fontSize:16, fontWeight:900, marginTop:2 }}>{s.value}</div>
                  <div style={{ fontSize:10, color:"#a7a9be", fontWeight:600 }}>{s.label}</div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ margin:"16px 16px 0", background:"linear-gradient(135deg,rgba(255,107,107,0.15),rgba(255,142,83,0.15))", border:"1px solid rgba(255,107,107,0.3)", borderRadius:14, padding:"12px 16px", display:"flex", alignItems:"center", gap:12 }}>
            <div style={{ fontSize:28 }}>⏰</div>
            <div>
              <p style={{ fontWeight:800, fontSize:13 }}>{daysUntilMonday()===0?"Contribution due TODAY!":`Next contribution in ${daysUntilMonday()} day${daysUntilMonday()>1?"s":""}`}</p>
              <p style={{ fontSize:11, color:"#a7a9be", marginTop:2 }}>₵{CONTRIBUTION} per member · Every Monday</p>
            </div>
          </div>

          {!isAdmin && (
            <div style={{ margin:"10px 16px 0", background:"rgba(78,205,196,0.08)", border:"1px solid rgba(78,205,196,0.2)", borderRadius:14, padding:"10px 16px", display:"flex", alignItems:"center", gap:10 }}>
              <span style={{ fontSize:18 }}>ℹ️</span>
              <p style={{ fontSize:12, color:"#4ECDC4", fontWeight:600 }}>Go to Payments to upload your proof after sending your contribution</p>
            </div>
          )}

          {weeks[currentWeek] && (
            <div style={{ padding:"16px 16px 0" }}>
              <p style={{ fontSize:11, fontWeight:700, color:"#a7a9be", letterSpacing:2, textTransform:"uppercase", marginBottom:10 }}>This Week's Collector</p>
              <div className="card" style={{ padding:16, display:"flex", alignItems:"center", gap:14, background:"linear-gradient(135deg,rgba(78,205,196,0.1),rgba(78,205,196,0.05))", border:"1px solid rgba(78,205,196,0.2)" }}>
                <div style={{ width:52, height:52, borderRadius:"50%", background:weeks[currentWeek].collector.color, display:"flex", alignItems:"center", justifyContent:"center", fontSize:18, fontWeight:900, color:"#0F0E17", boxShadow:`0 0 20px ${weeks[currentWeek].collector.color}66` }}>
                  {weeks[currentWeek].collector.avatar}
                </div>
                <div style={{ flex:1 }}>
                  <p style={{ fontWeight:800, fontSize:16 }}>{weeks[currentWeek].collector.name}</p>
                  <p style={{ fontSize:12, color:"#4ECDC4", fontWeight:700 }}>Collects ₵{weeks[currentWeek].payout.toLocaleString()} 🎉</p>
                  <p style={{ fontSize:11, color:"#a7a9be", marginTop:2 }}>{formatDate(weeks[currentWeek].startDate)} – {formatDate(weeks[currentWeek].endDate)}</p>
                </div>
                <div style={{ textAlign:"center" }}>
                  <div style={{ fontSize:20, fontWeight:900, color:"#4ECDC4" }}>{paidCount(currentWeek)}/{members.length}</div>
                  <div style={{ fontSize:10, color:"#a7a9be" }}>Confirmed</div>
                </div>
              </div>
            </div>
          )}

          {members.length===0 && (
            <div style={{ textAlign:"center", padding:"40px 20px" }}>
              <div style={{ fontSize:48, marginBottom:12 }}>👥</div>
              <p style={{ fontWeight:800, fontSize:16, marginBottom:8 }}>No members yet</p>
              {isAdmin
                ? <button className="btn-red" onClick={()=>setScreen("members")} style={{ padding:"12px 24px", fontSize:14 }}>Add First Member</button>
                : <p style={{ color:"#a7a9be", fontSize:13 }}>Ask the group admin to add members.</p>
              }
            </div>
          )}

          {members.length>0 && (
            <div style={{ padding:"16px 16px 0" }}>
              <p style={{ fontSize:11, fontWeight:700, color:"#a7a9be", letterSpacing:2, textTransform:"uppercase", marginBottom:10 }}>Quick Actions</p>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
                {[
                  { label:"Payments", icon:"✅", s:"payments", color:"#4ECDC4" },
                  { label:"Schedule", icon:"📋", s:"schedule", color:"#FFE66D" },
                  { label:"Members",  icon:"👥", s:"members",  color:"#FF6B6B" },
                  { label:"Stats",    icon:"📊", s:"stats",    color:"#B4A7D6" },
                ].map((a)=>(
                  <button key={a.s} onClick={()=>setScreen(a.s)} style={{ background:`${a.color}15`, border:`1px solid ${a.color}30`, borderRadius:14, padding:"16px 14px", cursor:"pointer", display:"flex", alignItems:"center", gap:10, color:"white", fontFamily:"inherit" }}>
                    <span style={{ fontSize:22 }}>{a.icon}</span>
                    <span style={{ fontWeight:700, fontSize:13 }}>{a.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {notifications.slice(0,3).length>0 && (
            <div style={{ padding:"16px 16px 0" }}>
              <p style={{ fontSize:11, fontWeight:700, color:"#a7a9be", letterSpacing:2, textTransform:"uppercase", marginBottom:10 }}>Recent Activity</p>
              {notifications.slice(0,3).map((n)=>(
                <div key={n.id} className="card" style={{ padding:"12px 14px", marginBottom:8, display:"flex", alignItems:"center", gap:12 }}>
                  <div style={{ fontSize:20 }}>{n.type==="success"?"✅":n.type==="urgent"?"⚠️":"ℹ️"}</div>
                  <p style={{ fontWeight:700, fontSize:13, flex:1 }}>{n.text}</p>
                  {!n.read && <div style={{ width:8, height:8, borderRadius:"50%", background:"#FF6B6B", flexShrink:0 }} />}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PAYMENTS */}
      {screen==="payments" && (
        <div className="fade-in" style={{ paddingBottom:80 }}>
          <div style={{ background:"#16213e", padding:"52px 20px 20px", borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
            <button onClick={()=>setScreen("home")} style={{ background:"none", border:"none", color:"#a7a9be", cursor:"pointer", fontSize:13, fontWeight:700, marginBottom:8 }}>← Back</button>
            <h2 style={{ fontWeight:900, fontSize:22, fontFamily:"'Space Grotesk',sans-serif" }}>Payments</h2>
            <p style={{ fontSize:11, color:isAdmin?"#FFE66D":"#4ECDC4", fontWeight:700, marginTop:4 }}>
              {isAdmin?"👑 Tap Confirm to approve payments":"📸 Tap the camera icon to upload your proof"}
            </p>
            <div style={{ display:"flex", gap:8, marginTop:12, overflowX:"auto", paddingBottom:4 }}>
              {weeks.map((_,i)=>(
                <button key={i} onClick={()=>setCurrentWeek(i)} style={{ background:currentWeek===i?"#FF6B6B":"rgba(255,255,255,0.08)", border:"none", borderRadius:10, padding:"6px 14px", color:"white", fontFamily:"inherit", fontWeight:700, fontSize:12, cursor:"pointer", whiteSpace:"nowrap" }}>
                  Wk {i+1}
                </button>
              ))}
            </div>
          </div>
          <div style={{ padding:16 }}>
            {weeks[currentWeek] && (
              <div className="card" style={{ padding:"12px 16px", marginBottom:14, background:"linear-gradient(135deg,rgba(78,205,196,0.1),rgba(78,205,196,0.05))", border:"1px solid rgba(78,205,196,0.2)" }}>
                <p style={{ fontSize:12, color:"#4ECDC4", fontWeight:700 }}>Week {currentWeek+1} Collector</p>
                <p style={{ fontWeight:800, fontSize:16, marginTop:2 }}>{weeks[currentWeek].collector.name}</p>
                <div style={{ marginTop:8, background:"rgba(255,255,255,0.06)", borderRadius:8, height:6 }}>
                  <div style={{ height:"100%", borderRadius:8, background:"linear-gradient(90deg,#4ECDC4,#44af69)", width:`${members.length?(paidCount(currentWeek)/members.length)*100:0}%`, transition:"width 0.4s" }} />
                </div>
                <p style={{ fontSize:11, color:"#a7a9be", marginTop:4 }}>{paidCount(currentWeek)} of {members.length} confirmed · ₵{paidCount(currentWeek)*CONTRIBUTION} collected</p>
              </div>
            )}

            {members.map((m)=>{
              const payment   = getPayment(currentWeek, m.id);
              const confirmed = !!payment?.confirmed;
              const proofReady= !!payment?.proofUrl;
              return (
                <div key={m.id} className="card" style={{ padding:"14px 16px", marginBottom:10, background:confirmed?"rgba(78,205,196,0.06)":proofReady?"rgba(255,230,109,0.05)":"rgba(255,255,255,0.03)" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                    <div style={{ width:44, height:44, borderRadius:"50%", background:m.color, display:"flex", alignItems:"center", justifyContent:"center", fontSize:15, fontWeight:900, color:"#0F0E17", flexShrink:0 }}>{m.avatar}</div>
                    <div style={{ flex:1 }}>
                      <p style={{ fontWeight:700, fontSize:14 }}>{m.name}</p>
                      <p style={{ fontSize:11, fontWeight:700, marginTop:2, color:confirmed?"#4ECDC4":proofReady?"#FFE66D":"#a7a9be" }}>
                        {confirmed?"✓ Confirmed":proofReady?"⏳ Proof uploaded":"No proof yet"}
                      </p>
                    </div>
                    <div style={{ display:"flex", gap:6 }}>
                      <button onClick={()=>openProofUpload(currentWeek,m.id)} title="Upload payment proof"
                        style={{ background:"rgba(255,230,109,0.15)", border:"1px solid rgba(255,230,109,0.3)", borderRadius:10, padding:"8px 10px", cursor:"pointer", fontSize:16 }}>📸</button>
                      {proofReady && (
                        <button onClick={()=>setViewingProof(payment.proofUrl)} title="View proof"
                          style={{ background:"rgba(78,205,196,0.15)", border:"1px solid rgba(78,205,196,0.3)", borderRadius:10, padding:"8px 10px", cursor:"pointer", fontSize:16 }}>👁</button>
                      )}
                      {isAdmin && (
                        <button disabled={saving} onClick={()=>confirmPayment(currentWeek,m.id)}
                          style={{ background:confirmed?"#4ECDC4":"rgba(255,255,255,0.08)", border:confirmed?"none":"1px solid rgba(255,255,255,0.2)", borderRadius:10, padding:"8px 12px", cursor:"pointer", color:confirmed?"#0F0E17":"white", fontFamily:"inherit", fontWeight:800, fontSize:12 }}>
                          {confirmed?"✓":"Confirm"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            <div className="card" style={{ padding:"12px 16px", marginTop:4 }}>
              <p style={{ fontSize:11, fontWeight:700, color:"#a7a9be", marginBottom:8 }}>Legend</p>
              {[
                { dot:"#4ECDC4", text:"Payment confirmed by admin" },
                { dot:"#FFE66D", text:"Proof uploaded — waiting for admin" },
                { dot:"#555",    text:"No proof submitted yet" },
              ].map((l,i)=>(
                <div key={i} style={{ display:"flex", alignItems:"center", gap:8, marginBottom:4 }}>
                  <div style={{ width:10, height:10, borderRadius:"50%", background:l.dot, flexShrink:0 }} />
                  <p style={{ fontSize:11, color:"#a7a9be" }}>{l.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SCHEDULE */}
      {screen==="schedule" && (
        <div className="fade-in" style={{ paddingBottom:80 }}>
          <div style={{ background:"#16213e", padding:"52px 20px 20px", borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
            <button onClick={()=>setScreen("home")} style={{ background:"none", border:"none", color:"#a7a9be", cursor:"pointer", fontSize:13, fontWeight:700, marginBottom:8 }}>← Back</button>
            <h2 style={{ fontWeight:900, fontSize:22, fontFamily:"'Space Grotesk',sans-serif" }}>Full Schedule</h2>
          </div>
          <div style={{ padding:16 }}>
            {weeks.map((w,i)=>{
              const isCurrent=i===currentWeek, isPast=i<currentWeek;
              return (
                <div key={i} className="card" style={{ padding:"14px 16px", marginBottom:10, display:"flex", gap:14, border:isCurrent?"1px solid #FF6B6B66":"1px solid rgba(255,255,255,0.08)", background:isCurrent?"rgba(255,107,107,0.07)":isPast?"rgba(255,255,255,0.02)":"rgba(255,255,255,0.04)" }}>
                  <div style={{ minWidth:40, textAlign:"center" }}>
                    <div style={{ width:36, height:36, borderRadius:"50%", background:isCurrent?"#FF6B6B":isPast?"rgba(255,255,255,0.1)":"rgba(255,255,255,0.06)", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:900, fontSize:14, color:isPast?"#a7a9be":"white" }}>{i+1}</div>
                  </div>
                  <div style={{ flex:1 }}>
                    <div style={{ display:"flex", justifyContent:"space-between" }}>
                      <div>
                        <p style={{ fontWeight:800, fontSize:14, color:isPast?"#a7a9be":"white" }}>{w.collector.name}</p>
                        <p style={{ fontSize:11, color:"#a7a9be", marginTop:2 }}>{formatDate(w.startDate)} – {formatDate(w.endDate)}</p>
                      </div>
                      <div style={{ textAlign:"right" }}>
                        <p style={{ fontWeight:800, fontSize:14, color:isPast?"#a7a9be":"#FFE66D" }}>₵{w.payout.toLocaleString()}</p>
                        {isCurrent && <span className="tag" style={{ background:"#FF6B6B20", color:"#FF6B6B" }}>NOW</span>}
                        {isPast    && <span className="tag" style={{ background:"rgba(255,255,255,0.08)", color:"#a7a9be" }}>Done</span>}
                      </div>
                    </div>
                    <div style={{ marginTop:8, display:"flex", gap:4, flexWrap:"wrap" }}>
                      {members.map((m)=>(
                        <div key={m.id} style={{ width:24, height:24, borderRadius:"50%", background:isConfirmed(i,m.id)?m.color:"rgba(255,255,255,0.1)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:8, fontWeight:900, color:"#0F0E17" }}>
                          {isConfirmed(i,m.id)?m.avatar[0]:"?"}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* MEMBERS */}
      {screen==="members" && (
        <div className="fade-in" style={{ paddingBottom:80 }}>
          <div style={{ background:"#16213e", padding:"52px 20px 20px", borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
            <button onClick={()=>setScreen("home")} style={{ background:"none", border:"none", color:"#a7a9be", cursor:"pointer", fontSize:13, fontWeight:700, marginBottom:8 }}>← Back</button>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
              <div>
                <h2 style={{ fontWeight:900, fontSize:22, fontFamily:"'Space Grotesk',sans-serif" }}>Members</h2>
                <p style={{ fontSize:12, color:"#a7a9be", marginTop:2 }}>{members.length} in group</p>
              </div>
              {isAdmin && <button onClick={()=>setShowAddMember(true)} className="btn-red" style={{ padding:"10px 16px", fontSize:13 }}>+ Add</button>}
            </div>
          </div>
          <div style={{ padding:16 }}>
            {!isAdmin && (
              <div style={{ padding:"10px 14px", background:"rgba(78,205,196,0.08)", border:"1px solid rgba(78,205,196,0.2)", borderRadius:12, marginBottom:14 }}>
                <p style={{ fontSize:12, color:"#4ECDC4", fontWeight:700 }}>👁 View only — only the admin can add or remove members</p>
              </div>
            )}
            {members.map((m)=>{
              const collWeekIdx = weeks.findIndex((w)=>w.collector.id===m.id);
              return (
                <div key={m.id} className="card" style={{ padding:16, marginBottom:10, cursor:"pointer" }} onClick={()=>{ setSelectedMember(m); setScreen("memberDetail"); }}>
                  <div style={{ display:"flex", alignItems:"center", gap:14 }}>
                    <div style={{ width:50, height:50, borderRadius:"50%", background:m.color, display:"flex", alignItems:"center", justifyContent:"center", fontSize:17, fontWeight:900, color:"#0F0E17", flexShrink:0 }}>{m.avatar}</div>
                    <div style={{ flex:1 }}>
                      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                        <p style={{ fontWeight:800, fontSize:15 }}>{m.name}</p>
                        <span className="tag" style={{ background:`${m.color}25`, color:m.color }}>#{m.position}</span>
                      </div>
                      <p style={{ fontSize:11, color:"#a7a9be", marginTop:2 }}>{m.phone||"No phone"}</p>
                      <div style={{ display:"flex", gap:12, marginTop:6 }}>
                        <span style={{ fontSize:11, color:"#4ECDC4", fontWeight:700 }}>₵{totalContributed(m.id)} paid</span>
                        {collWeekIdx>=0 && <span style={{ fontSize:11, color:"#FFE66D", fontWeight:700 }}>Collects Wk {collWeekIdx+1}</span>}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {showAddMember && isAdmin && (
            <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.8)", display:"flex", alignItems:"flex-end", zIndex:999 }} onClick={()=>setShowAddMember(false)}>
              <div style={{ background:"#1a1a2e", borderRadius:"20px 20px 0 0", padding:"24px 20px 44px", width:"100%", border:"1px solid rgba(255,255,255,0.1)" }} onClick={(e)=>e.stopPropagation()}>
                <h3 style={{ fontWeight:900, fontSize:18, marginBottom:20 }}>Add New Member</h3>
                <input value={newMember.name} onChange={(e)=>setNewMember((p)=>({...p,name:e.target.value}))} placeholder="Full Name *" style={{ width:"100%", padding:"14px 16px", borderRadius:12, border:"1px solid rgba(255,255,255,0.15)", background:"rgba(255,255,255,0.06)", color:"white", fontSize:14, marginBottom:12, outline:"none" }} />
                <input value={newMember.phone} onChange={(e)=>setNewMember((p)=>({...p,phone:e.target.value}))} placeholder="Phone Number" style={{ width:"100%", padding:"14px 16px", borderRadius:12, border:"1px solid rgba(255,255,255,0.15)", background:"rgba(255,255,255,0.06)", color:"white", fontSize:14, marginBottom:16, outline:"none" }} />
                <button className="btn-red" disabled={saving||!newMember.name.trim()} onClick={addMember} style={{ width:"100%", padding:16, fontSize:15 }}>{saving?"Adding…":"Add Member"}</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MEMBER DETAIL */}
      {screen==="memberDetail" && selectedMember && (
        <div className="fade-in" style={{ paddingBottom:80 }}>
          <div style={{ background:"linear-gradient(135deg,#1a1a2e,#16213e)", padding:"52px 20px 28px", textAlign:"center", borderBottom:"1px solid rgba(255,255,255,0.06)", position:"relative" }}>
            <button onClick={()=>setScreen("members")} style={{ background:"none", border:"none", color:"#a7a9be", cursor:"pointer", fontSize:13, fontWeight:700, position:"absolute", left:20, top:52 }}>← Back</button>
            {isAdmin && <button onClick={()=>removeMember(selectedMember.id,selectedMember.name)} style={{ background:"rgba(255,107,107,0.15)", border:"1px solid rgba(255,107,107,0.3)", borderRadius:10, padding:"6px 12px", cursor:"pointer", color:"#FF6B6B", fontSize:12, fontWeight:700, position:"absolute", right:20, top:52 }}>Remove</button>}
            <div style={{ width:72, height:72, borderRadius:"50%", background:selectedMember.color, display:"flex", alignItems:"center", justifyContent:"center", fontSize:24, fontWeight:900, color:"#0F0E17", margin:"0 auto 12px", boxShadow:`0 0 30px ${selectedMember.color}88` }}>{selectedMember.avatar}</div>
            <h2 style={{ fontWeight:900, fontSize:20 }}>{selectedMember.name}</h2>
            <p style={{ color:"#a7a9be", fontSize:13, marginTop:4 }}>{selectedMember.phone||"No phone"}</p>
            <span className="tag" style={{ background:`${selectedMember.color}25`, color:selectedMember.color, marginTop:10, display:"inline-block" }}>Position #{selectedMember.position}</span>
          </div>
          <div style={{ padding:16 }}>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:16 }}>
              {[
                { label:"Total Paid",   value:`₵${totalContributed(selectedMember.id)}`, color:"#4ECDC4" },
                { label:"Will Receive", value:`₵${members.length*CONTRIBUTION}`,          color:"#B4A7D6" },
                { label:"Coll. Week",   value:`Week ${selectedMember.position}`,           color:"#FFE66D" },
                { label:"Paid Weeks",   value:`${weeks.filter((_,i)=>isConfirmed(i,selectedMember.id)).length}/${weeks.length}`, color:"#FF6B6B" },
              ].map((s)=>(
                <div key={s.label} className="card" style={{ padding:"14px 16px" }}>
                  <p style={{ fontSize:11, color:"#a7a9be", fontWeight:600 }}>{s.label}</p>
                  <p style={{ fontSize:20, fontWeight:900, color:s.color, marginTop:4 }}>{s.value}</p>
                </div>
              ))}
            </div>
            <p style={{ fontSize:11, fontWeight:700, color:"#a7a9be", letterSpacing:2, textTransform:"uppercase", marginBottom:10 }}>Payment History</p>
            {weeks.map((w,i)=>{
              const payment   = getPayment(i,selectedMember.id);
              const confirmed = !!payment?.confirmed;
              const hasProof  = !!payment?.proofUrl;
              return (
                <div key={i} className="card" style={{ padding:"12px 16px", marginBottom:8, display:"flex", alignItems:"center", gap:12, background:confirmed?"rgba(78,205,196,0.05)":"rgba(255,107,107,0.03)" }}>
                  <div style={{ width:32, height:32, borderRadius:"50%", background:confirmed?"#4ECDC4":hasProof?"#FFE66D30":"rgba(255,107,107,0.3)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:14 }}>
                    {confirmed?"✓":hasProof?"⏳":"✗"}
                  </div>
                  <div style={{ flex:1 }}>
                    <p style={{ fontWeight:700, fontSize:13 }}>Week {i+1}</p>
                    <p style={{ fontSize:11, color:"#a7a9be" }}>{formatDate(w.startDate)}</p>
                  </div>
                  <div style={{ display:"flex", gap:6, alignItems:"center" }}>
                    {hasProof && <button onClick={()=>setViewingProof(payment.proofUrl)} style={{ background:"rgba(78,205,196,0.15)", border:"none", borderRadius:8, padding:"4px 8px", cursor:"pointer", color:"#4ECDC4", fontSize:12, fontWeight:700 }}>View</button>}
                    <span style={{ fontWeight:800, fontSize:13, color:confirmed?"#4ECDC4":hasProof?"#FFE66D":"#FF6B6B" }}>
                      {confirmed?`+₵${CONTRIBUTION}`:hasProof?"Pending":"Not paid"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* STATS */}
      {screen==="stats" && (
        <div className="fade-in" style={{ paddingBottom:80 }}>
          <div style={{ background:"#16213e", padding:"52px 20px 20px", borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
            <button onClick={()=>setScreen("home")} style={{ background:"none", border:"none", color:"#a7a9be", cursor:"pointer", fontSize:13, fontWeight:700, marginBottom:8 }}>← Back</button>
            <h2 style={{ fontWeight:900, fontSize:22, fontFamily:"'Space Grotesk',sans-serif" }}>Group Stats</h2>
          </div>
          <div style={{ padding:16 }}>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:16 }}>
              {[
                { label:"Distributed",     value:`₵${weeks.filter((_,i)=>i<currentWeek).reduce((s,w)=>s+w.payout,0).toLocaleString()}`, icon:"💸", color:"#4ECDC4" },
                { label:"Weeks Left",      value:Math.max(0,members.length-currentWeek-1),                                                icon:"⏳", color:"#FFE66D" },
                { label:"Proofs Uploaded", value:Object.values(payments).filter((p)=>p.proofUrl).length,                                  icon:"📸", color:"#B4A7D6" },
                { label:"Cycle Total",     value:`₵${(members.length*members.length*CONTRIBUTION).toLocaleString()}`,                     icon:"🏆", color:"#FF6B6B" },
              ].map((s)=>(
                <div key={s.label} className="card" style={{ padding:16, textAlign:"center" }}>
                  <div style={{ fontSize:28 }}>{s.icon}</div>
                  <p style={{ fontSize:20, fontWeight:900, color:s.color, marginTop:8 }}>{s.value}</p>
                  <p style={{ fontSize:11, color:"#a7a9be", marginTop:4 }}>{s.label}</p>
                </div>
              ))}
            </div>
            <p style={{ fontSize:11, fontWeight:700, color:"#a7a9be", letterSpacing:2, textTransform:"uppercase", marginBottom:10 }}>Member Rankings</p>
            {[...members].sort((a,b)=>totalContributed(b.id)-totalContributed(a.id)).map((m,rank)=>(
              <div key={m.id} className="card" style={{ padding:"12px 16px", marginBottom:8, display:"flex", alignItems:"center", gap:12 }}>
                <div style={{ fontSize:rank<3?22:16, minWidth:28 }}>{rank===0?"🥇":rank===1?"🥈":rank===2?"🥉":`#${rank+1}`}</div>
                <div style={{ width:36, height:36, borderRadius:"50%", background:m.color, display:"flex", alignItems:"center", justifyContent:"center", fontSize:12, fontWeight:900, color:"#0F0E17" }}>{m.avatar}</div>
                <div style={{ flex:1 }}>
                  <p style={{ fontWeight:700, fontSize:13 }}>{m.name}</p>
                  <div style={{ marginTop:4, background:"rgba(255,255,255,0.06)", borderRadius:4, height:4 }}>
                    <div style={{ height:"100%", background:m.color, borderRadius:4, width:`${weeks.length?(totalContributed(m.id)/(weeks.length*CONTRIBUTION))*100:0}%` }} />
                  </div>
                </div>
                <p style={{ fontWeight:800, fontSize:14, color:m.color }}>₵{totalContributed(m.id)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* NOTIFICATIONS */}
      {screen==="notifications" && (
        <div className="fade-in" style={{ paddingBottom:80 }}>
          <div style={{ background:"#16213e", padding:"52px 20px 20px", borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
            <button onClick={()=>setScreen("home")} style={{ background:"none", border:"none", color:"#a7a9be", cursor:"pointer", fontSize:13, fontWeight:700, marginBottom:8 }}>← Back</button>
            <h2 style={{ fontWeight:900, fontSize:22, fontFamily:"'Space Grotesk',sans-serif" }}>Notifications</h2>
          </div>
          <div style={{ padding:16 }}>
            {notifications.length===0 && <p style={{ textAlign:"center", color:"#a7a9be", padding:40 }}>No notifications yet</p>}
            {notifications.map((n)=>(
              <div key={n.id} onClick={()=>markNotifRead(n.id)} className="card" style={{ padding:"14px 16px", marginBottom:8, display:"flex", gap:12, background:!n.read?"rgba(255,107,107,0.05)":"rgba(255,255,255,0.02)", border:!n.read?"1px solid rgba(255,107,107,0.2)":"1px solid rgba(255,255,255,0.06)", cursor:"pointer" }}>
                <div style={{ width:36, height:36, borderRadius:"50%", background:n.type==="urgent"?"#FF6B6B20":n.type==="success"?"#4ECDC420":"#FFE66D20", display:"flex", alignItems:"center", justifyContent:"center", fontSize:16, flexShrink:0 }}>
                  {n.type==="urgent"?"⚠️":n.type==="success"?"✅":"ℹ️"}
                </div>
                <div style={{ flex:1 }}>
                  <p style={{ fontWeight:700, fontSize:13 }}>{n.text}</p>
                  {n.createdAt && <p style={{ fontSize:11, color:"#a7a9be", marginTop:2 }}>{n.createdAt.toDate?n.createdAt.toDate().toLocaleDateString():""}</p>}
                </div>
                {!n.read && <div style={{ width:8, height:8, borderRadius:"50%", background:"#FF6B6B", marginTop:4, flexShrink:0 }} />}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom Nav */}
      <div style={{ position:"fixed", bottom:0, left:"50%", transform:"translateX(-50%)", width:"100%", maxWidth:420, background:"rgba(15,14,23,0.95)", backdropFilter:"blur(20px)", borderTop:"1px solid rgba(255,255,255,0.08)", display:"flex", padding:"10px 0 16px" }}>
        {[
          { icon:"🏠", label:"Home",     s:"home" },
          { icon:"✅", label:"Payments", s:"payments" },
          { icon:"📋", label:"Schedule", s:"schedule" },
          { icon:"👥", label:"Members",  s:"members" },
          { icon:"📊", label:"Stats",    s:"stats" },
        ].map(({icon,label,s})=>(
          <button key={s} onClick={()=>setScreen(s)} style={{ flex:1, background:"none", border:"none", cursor:"pointer", display:"flex", flexDirection:"column", alignItems:"center", gap:4, color:screen===s?"#FF6B6B":"#a7a9be", transition:"all 0.2s" }}>
            <span style={{ fontSize:20 }}>{icon}</span>
            <span style={{ fontSize:9, fontWeight:700, fontFamily:"inherit" }}>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
