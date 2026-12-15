export async function camera() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('카메라를 지원하는 브라우저에서 열어 주세요.')
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
    stream.getTracks().forEach(track => track.stop())
  } catch (error) {
    if (error instanceof DOMException) {
      if (error.name === 'NotAllowedError') throw new Error('사이트 설정에서 카메라를 허용한 뒤 다시 확인해 주세요.')
      if (error.name === 'NotFoundError') throw new Error('연결된 카메라를 찾을 수 없어요.')
    }
    throw new Error('카메라를 사용하는 다른 앱을 닫고 다시 확인해 주세요.')
  }
}

export const locationOptions: PositionOptions = { timeout: 10000, maximumAge: 0, enableHighAccuracy: true }
export function locationCheck() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('이 브라우저는 위치 확인을 지원하지 않아요.'))
    navigator.geolocation.getCurrentPosition(
      resolve,
      error => {
        const message = error.code === 1 ? '사이트 설정에서 위치를 허용한 뒤 다시 확인해 주세요.'
          : error.code === 3 ? '요청 시간이 초과됐어요. 다시 확인해 주세요.'
          : '기기의 위치 서비스를 켜고 다시 확인해 주세요.'
        reject(new Error(message))
      },
      locationOptions,
    )
  })
}
