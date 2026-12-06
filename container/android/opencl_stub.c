// Link-time only OpenCL stubs for Android cross-compilation.
// Never package this library: Android loads the system driver or the existing clvk.
#include <stddef.h>
typedef void* cl_platform_id;
typedef void* cl_device_id;
typedef void* cl_context;
typedef void* cl_command_queue;
typedef void* cl_mem;
typedef void* cl_program;
typedef void* cl_kernel;
typedef void* cl_event;
typedef void* cl_sampler;
typedef int cl_int;
typedef unsigned int cl_uint;
typedef unsigned long cl_ulong;
typedef long cl_long;
typedef int cl_bool;
typedef unsigned long cl_bitfield;

// OpenCL 1.2 + 2.0 + 2.1 + 2.2 + extensions
// All return dummy values

cl_int clGetPlatformIDs(cl_uint a, cl_platform_id* b, cl_uint* c) { return -1; }
cl_int clGetPlatformInfo(cl_platform_id a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_int clGetDeviceIDs(cl_platform_id a, cl_uint b, cl_uint c, cl_device_id* d, cl_uint* e) { return -1; }
cl_int clGetDeviceInfo(cl_device_id a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_context clCreateContext(const void* a, cl_uint b, const cl_device_id* c, void* d, void* e, cl_int* f) { return 0; }
cl_context clCreateContextFromType(const void* a, cl_uint b, void* c, void* d, cl_int* e) { return 0; }
cl_int clReleaseContext(cl_context a) { return 0; }
cl_int clRetainContext(cl_context a) { return 0; }
cl_command_queue clCreateCommandQueue(cl_context a, cl_device_id b, cl_long c, cl_int* d) { return 0; }
cl_command_queue clCreateCommandQueueWithProperties(cl_context a, cl_device_id b, const void* c, cl_int* d) { return 0; }
cl_int clReleaseCommandQueue(cl_command_queue a) { return 0; }
cl_int clRetainCommandQueue(cl_command_queue a) { return 0; }
cl_int clGetCommandQueueInfo(cl_command_queue a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_mem clCreateBuffer(cl_context a, cl_ulong b, size_t c, void* d, cl_int* e) { return 0; }
cl_mem clCreateSubBuffer(cl_mem a, cl_ulong b, cl_uint c, const void* d, cl_int* e) { return 0; }
cl_mem clCreateImage(cl_context a, cl_ulong b, const void* c, const void* d, void* e, cl_int* f) { return 0; }
cl_mem clCreateImage2D(cl_context a, cl_ulong b, const void* c, size_t d, size_t e, size_t f, void* g, cl_int* h) { return 0; }
cl_mem clCreateImage3D(cl_context a, cl_ulong b, const void* c, size_t d, size_t e, size_t f, size_t g, size_t h, void* i, cl_int* j) { return 0; }
cl_int clReleaseMemObject(cl_mem a) { return 0; }
cl_int clRetainMemObject(cl_mem a) { return 0; }
cl_int clGetMemObjectInfo(cl_mem a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_int clGetImageInfo(cl_mem a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_program clCreateProgramWithSource(cl_context a, cl_uint b, const char** c, const size_t* d, cl_int* e) { return 0; }
cl_program clCreateProgramWithBinary(cl_context a, cl_uint b, const cl_device_id* c, const size_t* d, const unsigned char** e, cl_int* f, cl_int* g) { return 0; }
cl_program clCreateProgramWithIL(cl_context a, const void* b, size_t c, cl_int* d) { return 0; }
cl_program clCreateProgramWithBuiltInKernels(cl_context a, cl_uint b, const cl_device_id* c, const char* d, cl_int* e) { return 0; }
cl_int clBuildProgram(cl_program a, cl_uint b, const cl_device_id* c, const char* d, void* e, void* f) { return -1; }
cl_int clCompileProgram(cl_program a, cl_uint b, const cl_device_id* c, const char* d, cl_uint e, const cl_program* f, const char** g, void* h, void* i) { return -1; }
cl_program clLinkProgram(cl_context a, cl_uint b, const cl_device_id* c, const char* d, cl_uint e, const cl_program* f, void* g, void* h, cl_int* i) { return 0; }
cl_int clReleaseProgram(cl_program a) { return 0; }
cl_int clRetainProgram(cl_program a) { return 0; }
cl_int clGetProgramInfo(cl_program a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_int clGetProgramBuildInfo(cl_program a, cl_device_id b, cl_uint c, size_t d, void* e, size_t* f) { return -1; }
cl_int clUnloadPlatformCompiler(cl_platform_id a) { return 0; }
cl_kernel clCreateKernel(cl_program a, const char* b, cl_int* c) { return 0; }
cl_int clCreateKernelsInProgram(cl_program a, cl_uint b, cl_kernel* c, cl_uint* d) { return -1; }
cl_int clReleaseKernel(cl_kernel a) { return 0; }
cl_int clRetainKernel(cl_kernel a) { return 0; }
cl_int clSetKernelArg(cl_kernel a, cl_uint b, size_t c, const void* d) { return -1; }
cl_int clGetKernelInfo(cl_kernel a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_int clGetKernelWorkGroupInfo(cl_kernel a, cl_device_id b, cl_uint c, size_t d, void* e, size_t* f) { return -1; }
cl_int clGetKernelSubGroupInfo(cl_kernel a, cl_device_id b, cl_uint c, size_t d, const void* e, size_t f, void* g, size_t* h) { return -1; }
cl_int clEnqueueNDRangeKernel(cl_command_queue a, cl_kernel b, cl_uint c, const size_t* d, const size_t* e, const size_t* f, cl_uint g, const cl_event* h, cl_event* i) { return -1; }
cl_int clEnqueueReadBuffer(cl_command_queue a, cl_mem b, cl_bool c, size_t d, size_t e, void* f, cl_uint g, const cl_event* h, cl_event* i) { return -1; }
cl_int clEnqueueWriteBuffer(cl_command_queue a, cl_mem b, cl_bool c, size_t d, size_t e, const void* f, cl_uint g, const cl_event* h, cl_event* i) { return -1; }
cl_int clEnqueueCopyBuffer(cl_command_queue a, cl_mem b, cl_mem c, size_t d, size_t e, size_t f, cl_uint g, const cl_event* h, cl_event* i) { return -1; }
cl_int clEnqueueFillBuffer(cl_command_queue a, cl_mem b, const void* c, size_t d, size_t e, size_t f, cl_uint g, const cl_event* h, cl_event* i) { return -1; }
void* clEnqueueMapBuffer(cl_command_queue a, cl_mem b, cl_bool c, cl_ulong d, size_t e, size_t f, cl_uint g, const cl_event* h, cl_event* i, cl_int* j) { return 0; }
void* clEnqueueMapImage(cl_command_queue a, cl_mem b, cl_bool c, cl_ulong d, const size_t* e, const size_t* f, size_t* g, size_t* h, cl_uint i, const cl_event* j, cl_event* k, cl_int* l) { return 0; }
cl_int clEnqueueUnmapMemObject(cl_command_queue a, cl_mem b, void* c, cl_uint d, const cl_event* e, cl_event* f) { return -1; }
cl_int clEnqueueReadImage(cl_command_queue a, cl_mem b, cl_bool c, const size_t* d, const size_t* e, size_t f, size_t g, void* h, cl_uint i, const cl_event* j, cl_event* k) { return -1; }
cl_int clEnqueueWriteImage(cl_command_queue a, cl_mem b, cl_bool c, const size_t* d, const size_t* e, size_t f, size_t g, const void* h, cl_uint i, const cl_event* j, cl_event* k) { return -1; }
cl_int clEnqueueCopyImage(cl_command_queue a, cl_mem b, cl_mem c, const size_t* d, const size_t* e, const size_t* f, cl_uint g, const cl_event* h, cl_event* i) { return -1; }
cl_int clEnqueueFillImage(cl_command_queue a, cl_mem b, const void* c, const size_t* d, const size_t* e, cl_uint f, const cl_event* g, cl_event* h) { return -1; }
cl_int clEnqueueCopyBufferRect(cl_command_queue a, cl_mem b, cl_mem c, const size_t* d, const size_t* e, const size_t* f, size_t g, size_t h, size_t i, size_t j, cl_uint k, const cl_event* l, cl_event* m) { return -1; }
cl_int clEnqueueReadBufferRect(cl_command_queue a, cl_mem b, cl_bool c, const size_t* d, const size_t* e, const size_t* f, size_t g, size_t h, size_t i, size_t j, void* k, cl_uint l, const cl_event* m, cl_event* n) { return -1; }
cl_int clEnqueueWriteBufferRect(cl_command_queue a, cl_mem b, cl_bool c, const size_t* d, const size_t* e, const size_t* f, size_t g, size_t h, size_t i, size_t j, const void* k, cl_uint l, const cl_event* m, cl_event* n) { return -1; }
cl_int clEnqueueMigrateMemObjects(cl_command_queue a, cl_uint b, const cl_mem* c, cl_ulong d, cl_uint e, const cl_event* f, cl_event* g) { return -1; }
cl_int clEnqueueMarkerWithWaitList(cl_command_queue a, cl_uint b, const cl_event* c, cl_event* d) { return -1; }
cl_int clEnqueueBarrierWithWaitList(cl_command_queue a, cl_uint b, const cl_event* c, cl_event* d) { return -1; }
cl_int clEnqueueSVMMap(cl_command_queue a, cl_bool b, cl_ulong c, void* d, size_t e, cl_uint f, const cl_event* g, cl_event* h) { return -1; }
cl_int clEnqueueSVMUnmap(cl_command_queue a, void* b, cl_uint c, const cl_event* d, cl_event* e) { return -1; }
cl_int clEnqueueSVMMemcpy(cl_command_queue a, cl_bool b, void* c, const void* d, size_t e, cl_uint f, const cl_event* g, cl_event* h) { return -1; }
cl_int clEnqueueSVMMemFill(cl_command_queue a, void* b, const void* c, size_t d, size_t e, cl_uint f, const cl_event* g, cl_event* h) { return -1; }
void* clSVMAlloc(cl_context a, cl_ulong b, size_t c, cl_uint d) { return 0; }
void clSVMFree(cl_context a, void* b) {}
cl_int clFlush(cl_command_queue a) { return -1; }
cl_int clFinish(cl_command_queue a) { return -1; }
cl_int clReleaseEvent(cl_event a) { return 0; }
cl_int clRetainEvent(cl_event a) { return 0; }
cl_int clWaitForEvents(cl_uint a, const cl_event* b) { return -1; }
cl_int clGetEventInfo(cl_event a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_int clGetEventProfilingInfo(cl_event a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_sampler clCreateSampler(cl_context a, cl_bool b, cl_uint c, cl_uint d, cl_int* e) { return 0; }
cl_sampler clCreateSamplerWithProperties(cl_context a, const void* b, cl_int* c) { return 0; }
cl_int clReleaseSampler(cl_sampler a) { return 0; }
cl_int clGetSamplerInfo(cl_sampler a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_int clRetainDevice(cl_device_id a) { return 0; }
cl_int clReleaseDevice(cl_device_id a) { return 0; }
cl_int clCreateSubDevices(cl_device_id a, const void* b, cl_uint c, cl_device_id* d, cl_uint* e) { return -1; }
cl_int clGetContextInfo(cl_context a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
cl_int clSetDefaultDeviceCommandQueue(cl_context a, cl_device_id b, cl_command_queue c) { return -1; }
cl_int clGetDeviceAndHostTimer(cl_device_id a, cl_ulong* b, cl_ulong* c) { return -1; }
cl_int clGetHostTimer(cl_device_id a, cl_ulong* b) { return -1; }
cl_int clSetProgramReleaseCallback(cl_program a, void(*b)(cl_program, void*), void* c) { return -1; }
cl_int clSetProgramSpecializationConstant(cl_program a, cl_uint b, size_t c, const void* d) { return -1; }
cl_mem clCreateBufferWithProperties(cl_context a, const void* b, cl_ulong c, size_t d, void* e, cl_int* f) { return 0; }
cl_int clEnqueueMarker(cl_command_queue a, cl_event* b) { return -1; }
cl_int clEnqueueBarrier(cl_command_queue a) { return -1; }
cl_int clEnqueueWaitForEvents(cl_command_queue a, cl_uint b, const cl_event* c) { return -1; }
cl_int clEnqueueTask(cl_command_queue a, cl_kernel b, cl_uint c, const cl_event* d, cl_event* e) { return -1; }
void clUnloadCompiler(void) {}
cl_int clGetExtensionFunctionAddressForPlatform(cl_platform_id a, const char* b) { return -1; }
void* clGetExtensionFunctionAddress(const char* a) { return 0; }
cl_command_queue clCreateCommandQueueWithPropertiesKHR(cl_context a, cl_device_id b, const void* c, cl_int* d) { return 0; }
cl_int clGetKernelSubGroupInfoKHR(cl_kernel a, cl_device_id b, cl_uint c, size_t d, const void* e, size_t f, void* g, size_t* h) { return -1; }
cl_int clTerminateContextKHR(cl_context a) { return -1; }
cl_mem clCreatePipe(cl_context a, cl_ulong b, cl_uint c, cl_uint d, const void* e, cl_int* f) { return 0; }
cl_int clGetPipeInfo(cl_mem a, cl_uint b, size_t c, void* d, size_t* e) { return -1; }
