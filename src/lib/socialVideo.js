export function getSocialVideoContentType(file) {
  if (file?.type?.startsWith('video/')) return file.type
  const extension = String(file?.name ?? '').split('.').pop().toLowerCase()
  return ({ mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm', avi: 'video/x-msvideo', mkv: 'video/x-matroska' })[extension] || 'video/mp4'
}

export function uploadSocialVideoFile(file, uploadUrl, onProgress) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('PUT', uploadUrl)
    request.setRequestHeader('Content-Type', getSocialVideoContentType(file))
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round(event.loaded / event.total * 100))
    }
    request.onload = () => request.status >= 200 && request.status < 300
      ? resolve()
      : reject(new Error('Video upload failed. Please try again.'))
    request.onerror = () => reject(new Error('Video upload could not reach storage. Check your connection and try again.'))
    request.onabort = () => reject(new Error('Video upload was cancelled.'))
    request.send(file)
  })
}

// Advisory only. Files are uploaded unchanged; the destination decides acceptance.
export function getSocialVideoWarnings(file, metadata, platforms) {
  if (!file) return []
  const warnings = []
  if (!/\.(mp4|mov)$/i.test(file.name)) warnings.push('This format may not post. MP4 or MOV with H.264/HEVC video and AAC audio is the safest choice.')
  if (!file.size) warnings.push('This file is empty and cannot post.')
  if (platforms.instagram) {
    if (file.size > 300 * 1000 * 1000) warnings.push('This video is larger than 300 MB and may exceed Instagram’s publishing limit. Export a smaller file if Instagram rejects it.')
    if (Number.isFinite(metadata?.duration) && (metadata.duration < 3 || metadata.duration > 900)) warnings.push('Instagram Reels require a duration from 3 seconds to 15 minutes.')
    if (metadata?.width > 1920) warnings.push('Instagram Reels support a maximum width of 1920 pixels. This video may be rejected.')
  }
  if (platforms.facebook && file.size > 1000 * 1000 * 1000) warnings.push('This is a large video (over 1 GB). Facebook may reject it or take longer to upload and publish it.')
  if (metadata?.unreadable) warnings.push('Your browser cannot read this video. Its format or codec may also prevent posting.')
  return warnings
}
