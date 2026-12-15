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
export function locationCheck(maxAccuracyM=Infinity) {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!window.isSecureContext) return reject(new Error('위치를 사용하려면 HTTPS 주소로 접속하세요.'))
    if (!navigator.geolocation) return reject(new Error('이 브라우저는 위치 확인을 지원하지 않아요.'))
    let best:GeolocationPosition | undefined
    let settleTimer:number | undefined
    const finish = (error?:string) => {
      navigator.geolocation.clearWatch(watch)
      window.clearTimeout(deadline)
      window.clearTimeout(settleTimer)
      if (best && !error) resolve(best)
      else reject(new Error(error ?? '위치 측정 시간이 초과됐어요. 기기의 위치 설정을 확인하고 다시 측정하세요.'))
    }
    const deadline = window.setTimeout(()=>finish(),15000)
    const watch = navigator.geolocation.watchPosition(
      position => {
        if (Date.now()-position.timestamp > 30000) return
        if (!best || position.coords.accuracy <= best.coords.accuracy) best=position
        if (position.coords.accuracy <= maxAccuracyM) finish()
        else settleTimer ??= window.setTimeout(()=>finish(),4500)
      },
      error => {
        if (error.code === 1) finish('사이트 설정에서 위치를 허용하고 기기의 정확한 위치 권한을 켜 주세요.')
        else if (!best) finish(error.code === 3 ? '위치 측정 시간이 초과됐어요. 다시 측정하세요.' : '기기의 위치 서비스를 켜고 창가나 실외에서 다시 측정하세요.')
      },
      locationOptions,
    )
  })
}
