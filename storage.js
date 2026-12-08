/* Turtle Marketing Intelligence - Hardened Private File Storage Helper */
window.TMIStorage = {
  async uploadReport(client, profile, user, file, reportType, sandboxStore = null) {
    const check = window.TMISecurity.validateUploadFile(file, reportType);
    if (!check.ok) throw new Error(check.error);

    const checksum = await window.TMISecurity.computeSha256(file);
    const cleanName = window.TMISecurity.sanitizeFileName(file.name);
    const uuid = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `f-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    const path = `${profile.agency_id}/${user.id}/${uuid}-${cleanName}`;

    if (sandboxStore) {
      const text = await file.text().catch(() => '[binary file]');
      sandboxStore.uploadStorageFile(profile, path, text, check.mime);
      return {
        file_path: path,
        file_name: file.name,
        file_size_bytes: check.size,
        file_mime_type: check.mime,
        checksum_sha256: checksum,
      };
    }

    const { error } = await client.storage.from('tmi-reports').upload(path, file, {
      upsert: false,
      contentType: check.mime,
    });
    if (error) throw error;

    return {
      file_path: path,
      file_name: file.name,
      file_size_bytes: check.size,
      file_mime_type: check.mime,
      checksum_sha256: checksum,
    };
  },

  async downloadReport(client, profile, submission, sandboxStore = null) {
    if (sandboxStore) {
      const f = sandboxStore.readStorageFile(profile, submission.file_path);
      const blob = new Blob([f.content], { type: f.mime || 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = submission.file_name || 'report.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }

    const { data, error } = await client.storage
      .from('tmi-reports')
      .createSignedUrl(submission.file_path, 60);
    if (error) throw error;
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  },
};
