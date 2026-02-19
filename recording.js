// recording.js — simulates async recording upload after a call completes
const { pool } = require('./db');
const { broadcast } = require('./wsManager');

const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

async function scheduleRecordingUpload(callId) {
  // Create a pending recording entry
  await pool.query(
    `INSERT INTO recordings (call_id, status) VALUES ($1, 'pending')`,
    [callId]
  );

  // Simulate upload starting after 1-3s
  setTimeout(async () => {
    try {
      await pool.query(
        `UPDATE recordings SET status='uploading', started_at=NOW() WHERE call_id=$1`,
        [callId]
      );

      broadcast(callId, { event: 'recording_upload_started' });

      // Simulate upload duration: 2-10s
      const uploadDuration = rand(2000, 10000);
      setTimeout(async () => {
        try {
          const success = Math.random() > 0.05; // 95% success rate
          const status = success ? 'completed' : 'failed';
          const fileUrl = success
            ? `https://recordings.mock/${callId}/audio.mp3`
            : null;

          await pool.query(
            `UPDATE recordings 
             SET status=$1, file_url=$2, completed_at=NOW() 
             WHERE call_id=$3`,
            [status, fileUrl, callId]
          );

          broadcast(callId, {
            event: 'recording_upload_complete',
            status,
            file_url: fileUrl,
          });

          console.log(`🎙️  Recording [${callId}] upload ${status}`);
        } catch (err) {
          console.error('Recording upload completion error:', err.message);
        }
      }, uploadDuration);
    } catch (err) {
      console.error('Recording upload start error:', err.message);
    }
  }, rand(1000, 3000));
}

module.exports = { scheduleRecordingUpload };
