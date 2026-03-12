export async function safeRun(name, fn) {

  try {

    console.log(`Starting ${name}`)

    await fn()

    console.log(`${name} finished`)

  } catch (err) {

    console.error(`${name} crashed`, err)

  }

}
