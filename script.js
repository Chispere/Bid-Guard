/* script.js
   Central JS for BidGuard pages.
   Requires firebase.js to be loaded first (it provides auth, db, storage).
*/

/* ===== helpers ===== */
const $id = id => document.getElementById(id);
const log = (...a) => console.log('[BidGuard]', ...a);

/* ===== Vendor registration ===== */
const vendorRegisterForm = $id('vendorRegisterForm');
if (vendorRegisterForm) {
  vendorRegisterForm.addEventListener('submit', async e => {
    e.preventDefault();
    const name = $id('vendorName').value.trim();
    const email = $id('vendorEmail').value.trim();
    const password = $id('vendorPassword').value;
    const msg = $id('registerMsg');

    if (!name || !email || !password) {
      msg.textContent = 'Please fill out all fields.';
      msg.className = 'text-danger';
      return;
    }

    try {
      const userCred = await auth.createUserWithEmailAndPassword(email, password);
      const uid = userCred.user.uid;
      await db.collection('vendors').doc(uid).set({ name, email, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
      msg.textContent = 'Registration successful! Redirecting...';
      msg.className = 'text-success';
      setTimeout(()=> location.href='vendor-dashboard.html', 1200);
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'text-danger';
    }
  });
}

/* ===== Vendor login ===== */
const vendorLoginForm = $id('vendorLoginForm');
if (vendorLoginForm) {
  vendorLoginForm.addEventListener('submit', async e => {
    e.preventDefault();
    const email = $id('vendorEmail').value.trim();
    const password = $id('vendorPassword').value;
    const msg = $id('loginMsg');
    try {
      await auth.signInWithEmailAndPassword(email, password);
      location.href = 'vendor-dashboard.html';
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'text-danger';
    }
  });
}

/* ===== Admin login ===== */
const adminLoginForm = $id('adminLoginForm');
if (adminLoginForm) {
  adminLoginForm.addEventListener('submit', async e => {
    e.preventDefault();
    const email = $id('adminEmail').value.trim();
    const password = $id('adminPassword').value;
    const msg = $id('loginMsg');
    try {
      await auth.signInWithEmailAndPassword(email, password);
      location.href = 'admin-dashboard.html';
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'text-danger';
    }
  });
}

/* ===== Vendor dashboard: load projects ===== */
const projectsTableBody = document.querySelector('#projectsTable tbody');
if (projectsTableBody) {
  (async function loadProjects(){
    try {
      const snap = await db.collection('projects').orderBy('createdAt','desc').get();
      projectsTableBody.innerHTML = '';
      snap.forEach(doc => {
        const p = doc.data();
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${doc.id}</td>
          <td>${p.description || ''}</td>
          <td>${p.deadline || ''}</td>
          <td><a class="btn btn-sm btn-primary" href="bid-form.html?projectId=${encodeURIComponent(doc.id)}">Bid Now</a></td>
        `;
        projectsTableBody.appendChild(tr);
      });
      // update action buttons based on vendor bids
      postProcessVendorProjects();
    } catch (err) { console.error('loadProjects', err); }
  })();
}

/* ===== Vendor upload documents ===== */
const uploadDocsBtn = $id('uploadDocsBtn');
if (uploadDocsBtn) {
  uploadDocsBtn.addEventListener('click', async () => {
    const files = $id('docUpload').files;
    const uploadMsg = $id('uploadMsg');
    if (!files || files.length === 0) { uploadMsg.textContent='Select files to upload.'; uploadMsg.className='text-danger'; return; }
    const user = auth.currentUser;
    if (!user) { uploadMsg.textContent='You must be logged in.'; uploadMsg.className='text-danger'; return; }
    uploadMsg.textContent = 'Uploading...'; uploadMsg.className='';

    try {
      for (const file of files) {
        const ref = storage.ref().child(`vendor-docs/${user.uid}/${Date.now()}_${file.name}`);
        await ref.put(file);
        const url = await ref.getDownloadURL();
        await db.collection('vendors').doc(user.uid).collection('documents').add({ name: file.name, url, uploadedAt: firebase.firestore.FieldValue.serverTimestamp() });
      }
      uploadMsg.textContent = `${files.length} file(s) uploaded successfully.`; uploadMsg.className='text-success';
      $id('docUpload').value = '';
    } catch (err) {
      console.error('uploadDocs', err);
      uploadMsg.textContent = 'Upload failed: ' + err.message; uploadMsg.className = 'text-danger';
    }
  });
}

/* ===== Bid form (vendor) ===== */
const bidForm = $id('bidForm');
if (bidForm) {
  const params = new URLSearchParams(window.location.search);
  const projectId = params.get('projectId');

  (async function prefillProject(){
    if (!projectId) return;
    try {
      const doc = await db.collection('projects').doc(projectId).get();
      if (doc.exists && $id('projectName')) $id('projectName').value = doc.data().description || projectId;
    } catch(err) { console.error('prefillProject', err); }
  })();

  // show selected files list
  const proposalInput = $id('proposalFiles');
  if (proposalInput) {
    proposalInput.addEventListener('change', e => {
      const list = $id('proposalFilesList');
      const files = Array.from(e.target.files || []);
      if (!files.length) { list.innerHTML = '<span class="text-muted">No files chosen.</span>'; return; }
      list.innerHTML = files.map(f => `📎 ${f.name} <small class="text-secondary">(${Math.round(f.size/1024)} KB)</small>`).join('<br>');
    });
  }

  bidForm.addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $id('bidMsg');
    const user = auth.currentUser;
    if (!user) { msg.textContent='You must be logged in to place a bid.'; msg.className='text-danger'; return; }
    if (!projectId) { msg.textContent='Project ID missing.'; msg.className='text-danger'; return; }
    const amount = parseFloat($id('bidAmount').value);
    if (!amount || amount <= 0) { msg.textContent='Enter a valid bid amount.'; msg.className='text-danger'; return; }

    try {
      // upload files if any
      const files = $id('proposalFiles').files;
      const fileURLs = [];
      if (files && files.length) {
        for (const file of files) {
          const ref = storage.ref(`bids/${user.uid}/${Date.now()}_${file.name}`);
          await ref.put(file);
          fileURLs.push(await ref.getDownloadURL());
        }
      }
      const bidDoc = {
        projectId,
        vendorId: user.uid,
        amount,
        files: fileURLs,
        status: 'Pending',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      await db.collection('bids').add(bidDoc);
      msg.textContent = 'Bid submitted successfully!'; msg.className = 'text-success';
      setTimeout(()=> location.href='vendor-dashboard.html', 900);
    } catch (err) {
      console.error('submitBid', err);
      msg.textContent = 'Failed to submit bid: ' + err.message; msg.className = 'text-danger';
    }
  });
}

/* ===== Admin: upload project ===== */
const uploadProjectBtn = $id('uploadProjectBtn');
if (uploadProjectBtn) {
  uploadProjectBtn.addEventListener('click', async () => {
    const desc = $id('projectDesc').value.trim();
    const deadline = $id('projectDeadline').value;
    const msg = $id('projectMsg');
    if (!desc) { msg.textContent = 'Please enter a project description.'; msg.className='text-danger'; return; }
    try {
      await db.collection('projects').add({ description: desc, deadline: deadline || null, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
      msg.textContent = 'Project uploaded!'; msg.className='text-success';
      // refresh admin projects list
      displayAdminProjects();
    } catch (err) { msg.textContent = 'Upload failed: ' + err.message; msg.className = 'text-danger'; }
  });
}

/* ===== Display all bids (admin) ===== */
async function displayBids() {
  const tbody = document.querySelector('#bidsTable tbody');
  if (!tbody) return;
  tbody.innerHTML = '';
  try {
    const snap = await db.collection('bids').orderBy('createdAt','desc').get();
    for (const doc of snap.docs) {
      const b = doc.data();
      const vendorDoc = await db.collection('vendors').doc(b.vendorId).get().catch(()=>null);
      const projectDoc = await db.collection('projects').doc(b.projectId).get().catch(()=>null);
      const vendorName = vendorDoc && vendorDoc.exists ? vendorDoc.data().name : b.vendorId;
      const projectDesc = projectDoc && projectDoc.exists ? projectDoc.data().description : b.projectId;
      const filesHTML = (b.files||[]).map(u => `<a href="${u}" target="_blank" class="btn btn-sm btn-outline-primary me-1">View</a>`).join('');
      const aiScore = b.aiScore || '-';
      const status = b.status || 'Pending';
      tbody.innerHTML += `<tr>
        <td>${vendorName}</td>
        <td>${projectDesc}</td>
        <td>₦${Number(b.amount).toLocaleString()}</td>
        <td>${aiScore}</td>
        <td>${filesHTML}</td>
        <td>
          <button class="btn btn-sm btn-success me-1" onclick="acceptBidAndNotify('${doc.id}','${b.vendorId}')">Accept</button>
          <button class="btn btn-sm btn-danger me-1" onclick="rejectBidAndNotify('${doc.id}','${b.vendorId}')">Reject</button>
          <button class="btn btn-sm btn-outline-danger" onclick="deleteBid('${doc.id}')">Delete</button>
        </td></tr>`;
    }
  } catch (err) { console.error('displayBids', err); }
}

/* ===== Admin: display projects with actions ===== */
async function displayAdminProjects() {
  const tbody = document.querySelector('#adminProjectsTable tbody');
  if (!tbody) return;
  tbody.innerHTML = '';
  try {
    const snap = await db.collection('projects').orderBy('createdAt','desc').get();
    for (const doc of snap.docs) {
      const p = doc.data(); const pid = doc.id;
      // count bids
      const bidsSnap = await db.collection('bids').where('projectId','==',pid).get();
      const bidCount = bidsSnap.size;
      tbody.innerHTML += `<tr>
        <td>${pid}</td>
        <td>${p.description || ''}</td>
        <td>${p.deadline || ''}</td>
        <td>
          <button class="btn btn-sm btn-info btn-view-project-bids" data-project-id="${pid}">View Bids (${bidCount})</button>
          <button class="btn btn-sm btn-danger btn-delete-project ms-2" data-project-id="${pid}">Delete</button>
        </td>
      </tr>`;
    }

    // attach handlers (delegation small)
    tbody.querySelectorAll('.btn-delete-project').forEach(btn=>{
      btn.onclick = async (e) => {
        const pid = e.currentTarget.dataset.projectId;
        if (!confirm('Delete this project and all its bids?')) return;
        try {
          const bidsSnap = await db.collection('bids').where('projectId','==',pid).get();
          const ops = bidsSnap.docs.map(d => db.collection('bids').doc(d.id).delete());
          ops.push(db.collection('projects').doc(pid).delete());
          await Promise.all(ops);
          alert('Project and its bids deleted.');
          displayAdminProjects(); displayBids();
        } catch (err) { alert('Delete failed: ' + err.message); }
      };
    });

    tbody.querySelectorAll('.btn-view-project-bids').forEach(btn=>{
      btn.onclick = async (e) => {
        const pid = e.currentTarget.dataset.projectId;
        const modalBody = $id('projectBidsModalBody');
        modalBody.innerHTML = 'Loading...';
        const bidsSnap = await db.collection('bids').where('projectId','==',pid).orderBy('createdAt','desc').get();
        if (bidsSnap.empty) { modalBody.innerHTML = '<p class="text-muted">No bids for this project.</p>'; }
        else {
          let html = '';
          for (const bd of bidsSnap.docs) {
            const b = bd.data();
            const vdoc = await db.collection('vendors').doc(b.vendorId).get().catch(()=>null);
            const vname = vdoc && vdoc.exists ? vdoc.data().name : b.vendorId;
            const filesHTML = (b.files||[]).map(u=>`<a href="${u}" target="_blank" class="btn btn-sm btn-outline-primary me-1">View</a>`).join('');
            html += `<div class="card p-2 mb-2">
              <strong>Bid ID:</strong> ${bd.id} &nbsp; <strong>Vendor:</strong> ${vname}<br/>
              <strong>Amount:</strong> ₦${Number(b.amount).toLocaleString()} &nbsp; <strong>Status:</strong> ${b.status||'Pending'}<br/>
              ${filesHTML}
              <div class="mt-2">
                <button class="btn btn-success btn-sm me-1" data-bid-id="${bd.id}" data-vendor-id="${b.vendorId}" data-action="accept">Accept</button>
                <button class="btn btn-danger btn-sm me-1" data-bid-id="${bd.id}" data-vendor-id="${b.vendorId}" data-action="reject">Reject</button>
                <button class="btn btn-outline-danger btn-sm" data-bid-id="${bd.id}" data-action="delete">Delete</button>
              </div></div>`;
          }
          modalBody.innerHTML = html;
          // attach inner handlers
          modalBody.querySelectorAll('button[data-action]').forEach(b=>{
            b.onclick = async (ev) => {
              const action = ev.currentTarget.dataset.action;
              const bidId = ev.currentTarget.dataset.bidId;
              const vendorId = ev.currentTarget.dataset.vendorId;
              if (action === 'accept') { await acceptBidAndNotify(bidId, vendorId); displayBids(); displayAdminProjects(); populateVendorBids(); }
              else if (action === 'reject') { await rejectBidAndNotify(bidId, vendorId); displayBids(); populateVendorBids(); }
              else if (action === 'delete') { if (!confirm('Delete this bid?')) return; await deleteBid(bidId); ev.currentTarget.closest('.card').remove(); }
            };
          });
        }
        // show modal
        const m = new bootstrap.Modal($id('projectBidsModal')); m.show();
      };
    });

  } catch (err) { console.error('displayAdminProjects', err); }
}

/* ===== AI Verifier (simple) ===== */
async function runAI() {
  try {
    const snap = await db.collection('bids').get();
    const ops = snap.docs.map(doc => {
      const b = doc.data();
      const score = (1000000 / (b.amount || 1)).toFixed(2);
      return db.collection('bids').doc(doc.id).update({ aiScore: score });
    });
    await Promise.all(ops);
    displayBids(); alert('AI scoring updated.');
  } catch (err) { console.error('runAI', err); alert('AI run failed: '+err.message); }
}

/* ===== Post-process vendor projects: show Awaiting Response ===== */
async function postProcessVendorProjects(){
  try {
    const tableBody = document.querySelector('#projectsTable tbody');
    if (!tableBody) return;
    const user = auth.currentUser;
    if (!user) { auth.onAuthStateChanged(u => u && postProcessVendorProjects()); return; }
    const bidSnap = await db.collection('bids').where('vendorId','==',user.uid).get();
    const bidProjectIds = new Set(bidSnap.docs.map(d => d.data().projectId));
    Array.from(tableBody.rows).forEach(row=>{
      const link = row.querySelector('a[href*="bid-form.html"]'); if (!link) return;
      const m = link.getAttribute('href').match(/projectId=([^&]+)/);
      if (!m) return;
      const pid = decodeURIComponent(m[1]);
      row.dataset.projectId = pid;
      if (bidProjectIds.has(pid)) row.cells[3].innerHTML = `<span class="badge-pending">Awaiting Response</span>`;
    });
  } catch (err) { console.error('postProcessVendorProjects', err); }
}

/* ===== Vendor: populate my bids table ===== */
async function populateVendorBids(){
  const tbody = document.querySelector('#myBidsTable tbody'); if (!tbody) return;
  tbody.innerHTML = '';
  const user = auth.currentUser;
  if (!user) { auth.onAuthStateChanged(u=>u&&populateVendorBids()); return; }
  try {
    const snap = await db.collection('bids').where('vendorId','==',user.uid).orderBy('createdAt','desc').get();
    if (snap.empty) { tbody.innerHTML = `<tr><td colspan="6" class="text-muted">You have not placed any bids yet.</td></tr>`; return; }
    for (const doc of snap.docs) {
      const b = doc.data();
      let projDesc = b.projectId;
      const pdoc = await db.collection('projects').doc(b.projectId).get().catch(()=>null);
      if (pdoc && pdoc.exists) projDesc = pdoc.data().description || projDesc;
      const filesHTML = (b.files || []).map(u => `<a href="${u}" target="_blank" class="btn btn-sm btn-outline-primary me-1">View</a>`).join('');
      const statusBadge = b.status === 'Accepted' ? '<span class="badge-accepted">Accepted</span>' : b.status === 'Rejected' ? '<span class="badge-rejected">Rejected</span>' : '<span class="badge-pending">Pending</span>';
      tbody.innerHTML += `<tr><td>${doc.id}</td><td>${projDesc}</td><td>₦${Number(b.amount).toLocaleString()}</td><td>${statusBadge}</td><td>${filesHTML}</td><td><button class="btn btn-sm btn-danger btn-delete-bid" data-bid-id="${doc.id}">Delete</button></td></tr>`;
    }
    tbody.querySelectorAll('.btn-delete-bid').forEach(btn => {
      btn.onclick = async (e) => {
        const bidId = e.currentTarget.dataset.bidId;
        if (!confirm('Delete this bid? This will remove it from admin view too.')) return;
        try { await db.collection('bids').doc(bidId).delete(); populateVendorBids(); displayBids(); postProcessVendorProjects(); } catch (err) { alert('Delete failed: ' + err.message); }
      };
    });
  } catch (err) { console.error('populateVendorBids', err); }
}

/* ===== Global delete bid (used by admin) ===== */
async function deleteBid(bidId) {
  if (!confirm('Delete this bid?')) return;
  try {
    await db.collection('bids').doc(bidId).delete();
    alert('Bid deleted.');
    displayBids(); populateVendorBids(); postProcessVendorProjects();
  } catch (err) { alert('Delete failed: ' + err.message); }
}
window.deleteBid = deleteBid;

/* ===== Accept/Reject with notification ===== */
async function sendVendorNotification(vendorId, payload){
  try {
    await db.collection('vendors').doc(vendorId).collection('notifications').add({ ...payload, createdAt: firebase.firestore.FieldValue.serverTimestamp(), read: false });
  } catch (err) { console.error('sendVendorNotification', err); }
}

async function acceptBidAndNotify(bidId, vendorId){
  try {
    await db.collection('bids').doc(bidId).update({ status: 'Accepted' });
    await sendVendorNotification(vendorId, { title: 'Bid Accepted', message: `Your bid (ID: ${bidId}) has been accepted.`, bidId });
    alert('Bid accepted and vendor notified.');
    displayBids(); populateVendorBids(); postProcessVendorProjects();
  } catch (err) { alert('Accept failed: ' + err.message); }
}
window.acceptBidAndNotify = acceptBidAndNotify;

async function rejectBidAndNotify(bidId, vendorId){
  try {
    await db.collection('bids').doc(bidId).update({ status: 'Rejected' });
    await sendVendorNotification(vendorId, { title: 'Bid Rejected', message: `Your bid (ID: ${bidId}) was rejected.`, bidId });
    alert('Bid rejected and vendor notified.');
    displayBids(); populateVendorBids(); postProcessVendorProjects();
  } catch (err) { alert('Reject failed: ' + err.message); }
}
window.rejectBidAndNotify = rejectBidAndNotify;

/* ===== Initialize admin views on load ===== */
document.addEventListener('DOMContentLoaded', () => {
  // Display admin tables if present
  displayBids();
  displayAdminProjects();
  // Populate vendor-specific things if on vendor page
  auth.onAuthStateChanged(user => {
    if (user) {
      postProcessVendorProjects();
      populateVendorBids();
    }
  });
});
